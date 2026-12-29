import { wallDateFromInstant } from '../../utils/appTime';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from '@react-native-vector-icons/ionicons';

import { apiClient } from '../../utils/apiClient';
import { clearSession } from '../../utils/session';
import { useTheme } from '../../context/ThemeContext';
import { onTaskSnoozed, snoozeReminder } from '../../utils/reminderScheduler';

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------
const goToLogin = navigation => {
  clearSession().catch(() => {});
  navigation.reset({
    index: 0,
    routes: [
      {
        name: 'AuthStack',
        state: { routes: [{ name: 'Login' }] },
      },
    ],
  });
};

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const formatDate = value => {
  if (!value) return null;
  const parts = String(value).slice(0, 10).split('-');
  if (parts.length !== 3) return String(value);
  const month = MONTHS[Number(parts[1]) - 1] || parts[1];
  return `${Number(parts[2])} ${month} ${parts[0]}`;
};

/** "09:30:00" / "09:30" -> "9:30 AM" */
const formatTime12 = value => {
  if (!value) return null;
  const [hRaw, mRaw] = String(value).slice(0, 5).split(':');
  const h = Number(hRaw);
  const m = Number(mRaw || 0);
  if (!Number.isFinite(h)) return null;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
};

const formatClock = date => {
  const wall = wallDateFromInstant(date) ?? new Date(NaN);
  const h = wall.getHours();
  const m = wall.getMinutes();
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
};

const SNOOZE_OPTIONS = [5, 10, 15, 30, 60];

// ---------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------
const ReminderAlarmScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();

  const { task, isAdvance } = route?.params || {};

  const [busyAction, setBusyAction] = useState(''); // 'done' | 'snooze' | ''
  const [snoozeMinutes, setSnoozeMinutes] = useState(10);

  const colors = useMemo(
    () => ({
      bg: isDark ? '#0B1220' : '#EEF3F9',
      card: isDark ? '#162032' : '#FFFFFF',
      text: isDark ? '#F1F5F9' : '#0F172A',
      muted: isDark ? '#94A3B8' : '#64748B',
      border: isDark ? '#263650' : '#E2E8F0',
      primary: '#2563EB',
      primarySoft: isDark ? 'rgba(59,130,246,0.16)' : 'rgba(37,99,235,0.10)',
      heroBg: isAdvance ? '#B45309' : '#B91C1C',
      success: '#16A34A',
    }),
    [isDark, isAdvance],
  );

  const taskTitle = task?.title || 'Task';
  const dueTime = formatTime12(task?.dueTime);
  const dueDate = formatDate(task?.dueDate);
  const busy = busyAction !== '';

  const handleApiError = (error, fallback) => {
    if (error?.isSessionExpired) {
      Alert.alert('Session Expired', 'Please login again.', [
        { text: 'OK', onPress: () => goToLogin(navigation) },
      ]);
      return;
    }
    Alert.alert('Error', error?.message || fallback);
  };

  // -------------------------------------------------------------------
  // MARK AS DONE — POST /api/Task/{id}/done
  // -------------------------------------------------------------------
  const handleMarkDone = async () => {
    if (!task?.id) {
      navigation.goBack();
      return;
    }
    setBusyAction('done');
    try {
      await apiClient(`/Task/${task.id}/done`, { method: 'POST' });
      Alert.alert('Task Completed', `"${taskTitle}" has been marked as done.`, [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (error) {
      handleApiError(error, 'Failed to complete task. Please try again.');
    } finally {
      setBusyAction('');
    }
  };

  // -------------------------------------------------------------------
  // SNOOZE — POST /api/Task/{id}/snooze { minutesToSnooze }
  //          + scheduler snoozeReminder() schedules the re-alarm.
  // FIXED: goes through apiClient (JSON Content-Type always set —
  // the missing header was the 415 "Failed to snooze task" bug).
  // -------------------------------------------------------------------
  const handleSnooze = async () => {
    if (!task?.id) {
      navigation.goBack();
      return;
    }
    setBusyAction('snooze');
    try {
      const data = await apiClient(`/Task/${task.id}/snooze`, {
        method: 'POST',
        body: JSON.stringify({ minutesToSnooze: snoozeMinutes }),
      });

      // Schedule the local re-alarm at the wake time. If the task is
      // not in the scheduler cache (rare), refresh the cache instead
      // of failing an otherwise successful snooze.
      let wakeAt = data?.wakeAt ? new Date(data.wakeAt).getTime() : null;
      try {
        wakeAt = await snoozeReminder(
          task.id,
          snoozeMinutes,
          isAdvance ? 'advance' : 'due',
        );
      } catch {
        await onTaskSnoozed(task.id).catch(() => {});
        if (!Number.isFinite(wakeAt)) {
          wakeAt = Date.now() + snoozeMinutes * 60000;
        }
      }

      Alert.alert(
        'Snoozed',
        `You'll be reminded again at ${formatClock(new Date(wakeAt))}.`,
        [{ text: 'OK', onPress: () => navigation.goBack() }],
      );
    } catch (error) {
      handleApiError(error, 'Failed to snooze task. Please try again.');
    } finally {
      setBusyAction('');
    }
  };

  // -------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------
  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle="light-content" backgroundColor={colors.heroBg} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        {/* ---------- Alarm hero ---------- */}
        <View style={[styles.hero, { backgroundColor: colors.heroBg }]}>
          <View style={styles.heroIconCircle}>
            <Icon
              name={isAdvance ? 'alarm-outline' : 'notifications-outline'}
              size={52}
              color="#FFFFFF"
            />
          </View>
          <Text style={styles.heroHeadline}>
            {isAdvance ? '30 MINUTES LEFT' : "IT'S TIME"}
          </Text>
          <Text style={styles.heroSub}>
            {isAdvance
              ? `Perform this task at ${dueTime || 'the due time'}`
              : 'Perform this task now'}
          </Text>
        </View>

        {/* ---------- Task card ---------- */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.taskTitle, { color: colors.text }]}>{taskTitle}</Text>

          {task?.description ? (
            <Text style={[styles.taskDescription, { color: colors.muted }]}>
              {task.description}
            </Text>
          ) : null}

          <View style={styles.metaRow}>
            <Icon name="calendar-outline" size={16} color={colors.primary} />
            <Text style={[styles.metaText, { color: colors.muted }]}>
              {dueDate || 'No date set'}
              {dueTime ? `  •  ${dueTime}` : ''}
            </Text>
          </View>

          {task?.createdByName ? (
            <View style={styles.metaRow}>
              <Icon name="person-outline" size={16} color={colors.muted} />
              <Text style={[styles.metaText, { color: colors.muted }]}>
                Created by {task.createdByName}
              </Text>
            </View>
          ) : null}
        </View>

        {/* ---------- Mark as done ---------- */}
        <TouchableOpacity
          style={[styles.doneBtn, { backgroundColor: colors.success }, busy && styles.disabled]}
          onPress={handleMarkDone}
          disabled={busy}
          activeOpacity={0.85}
        >
          {busyAction === 'done' ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Icon name="checkmark-circle-outline" size={20} color="#FFFFFF" />
              <Text style={styles.doneBtnText}>MARK AS DONE</Text>
            </>
          )}
        </TouchableOpacity>

        {/* ---------- Snooze ---------- */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.snoozeHeader}>
            <View style={[styles.snoozeIcon, { backgroundColor: colors.primarySoft }]}>
              <Icon name="alarm-outline" size={16} color={colors.primary} />
            </View>
            <View style={styles.snoozeHeaderText}>
              <Text style={[styles.snoozeTitle, { color: colors.text }]}>
                Snooze reminder
              </Text>
              <Text style={[styles.snoozeSub, { color: colors.muted }]}>
                Remind me again in…
              </Text>
            </View>
          </View>

          <View style={styles.chipRow}>
            {SNOOZE_OPTIONS.map(minutes => {
              const selected = snoozeMinutes === minutes;
              return (
                <TouchableOpacity
                  key={minutes}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.primarySoft,
                      borderColor: selected ? colors.primary : 'transparent',
                    },
                  ]}
                  onPress={() => setSnoozeMinutes(minutes)}
                  disabled={busy}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: selected ? '#FFFFFF' : colors.primary },
                    ]}
                  >
                    {minutes} min
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[
              styles.snoozeBtn,
              { backgroundColor: colors.primary },
              busy && styles.disabled,
            ]}
            onPress={handleSnooze}
            disabled={busy}
            activeOpacity={0.85}
          >
            {busyAction === 'snooze' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Icon name="alarm-outline" size={19} color="#FFFFFF" />
                <Text style={styles.snoozeBtnText}>
                  SNOOZE FOR {snoozeMinutes} MIN
                </Text>
              </>
            )}
          </TouchableOpacity>

          <Text style={[styles.snoozeNote, { color: colors.muted }]}>
            Snoozing keeps the task's original time — only the reminder
            is delayed.
          </Text>
        </View>

        {/* ---------- Dismiss ---------- */}
        <TouchableOpacity
          style={styles.dismissBtn}
          onPress={() => navigation.goBack()}
          disabled={busy}
          activeOpacity={0.75}
        >
          <Text style={[styles.dismissText, { color: colors.muted }]}>DISMISS</Text>
        </TouchableOpacity>

        <View style={{ height: 20 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

export default ReminderAlarmScreen;

// ---------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------
const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },

  hero: {
    alignItems: 'center',
    borderRadius: 20,
    paddingVertical: 30,
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  heroIconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  heroHeadline: {
    color: '#FFFFFF',
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 7,
  },
  heroSub: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 13.5,
    textAlign: 'center',
  },

  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  taskTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  taskDescription: { fontSize: 13, lineHeight: 19, marginBottom: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  metaText: { fontSize: 12.5, fontWeight: '600' },

  doneBtn: {
    minHeight: 52,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
  },
  doneBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.4 },
  disabled: { opacity: 0.65 },

  snoozeHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 13 },
  snoozeIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  snoozeHeaderText: { flex: 1 },
  snoozeTitle: { fontSize: 14, fontWeight: '800' },
  snoozeSub: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 13 },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipText: { fontSize: 12, fontWeight: '800' },

  snoozeBtn: {
    minHeight: 50,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  snoozeBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', letterSpacing: 0.4 },
  snoozeNote: { fontSize: 11, lineHeight: 16, marginTop: 10, textAlign: 'center' },

  dismissBtn: { paddingVertical: 12, alignItems: 'center' },
  dismissText: { fontSize: 13, fontWeight: '700', letterSpacing: 0.6 },
});
















































// import React, { useState } from 'react';
// import {
//   View,
//   Text,
//   StyleSheet,
//   TouchableOpacity,
//   ScrollView,
//   StatusBar,
//   ActivityIndicator,
//   Alert,
// } from 'react-native';
// import { SafeAreaView } from 'react-native-safe-area-context';
// import Icon from '@react-native-vector-icons/ionicons';
// import AsyncStorage from '@react-native-async-storage/async-storage';

// import { BASE_URL } from '../../config/api';
// import { useTheme } from '../../context/ThemeContext';
// import { onTaskSnoozed } from '../../utils/reminderScheduler';

// // ============================================================
// // RESET TO LOGIN
// // ============================================================
// const goToLogin = navigation => {
//   navigation.reset({
//     index: 0,
//     routes: [
//       {
//         name: 'AuthStack',
//         state: {
//           routes: [{ name: 'Login' }],
//         },
//       },
//     ],
//   });
// };

// // ============================================================
// // SMALL FORMATTERS (display only)
// // ============================================================
// const MONTHS = [
//   'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
//   'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
// ];

// const formatDate = value => {
//   if (!value) {
//     return null;
//   }

//   const parts = String(value).split('-');

//   if (parts.length !== 3) {
//     return String(value);
//   }

//   const year = parts[0];
//   const month = MONTHS[Number(parts[1]) - 1] || parts[1];
//   const day = Number(parts[2]);

//   return `${day} ${month} ${year}`;
// };

// // "09:30:00" / "09:30" -> "9:30 AM"
// const formatTime12 = value => {
//   if (!value) {
//     return null;
//   }

//   const time = String(value).slice(0, 5);
//   const [h, m] = time.split(':').map(Number);
//   const suffix = h >= 12 ? 'PM' : 'AM';
//   const hour = h % 12 === 0 ? 12 : h % 12;

//   return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
// };

// // ============================================================
// // REMINDER ALARM SCREEN
// //
// // The popup shown for a SELF task:
// //   * 30 minutes before the task time (isAdvance = true)
// //   * at the task time               (isAdvance = false)
// //
// // Actions: MARK AS DONE / SNOOZE / DISMISS
// // ============================================================
// const ReminderAlarmScreen = ({ navigation, route }) => {
//   const { isDark, theme } = useTheme();

//   const { task, isAdvance } = route?.params || {};

//   const [loading, setLoading] = useState(false);

//   // Dynamic Theme Colors
//   const bgColor = theme?.bg || '#F4F6F9';
//   const cardBg = theme?.card || '#FFFFFF';
//   const textColor = theme?.text || '#0F172A';
//   const subTextColor = isDark ? '#9CA3AF' : '#64748B';
//   const navBg = theme?.bottomNav || '#0F172A';

//   const taskTitle = task?.title || 'Task';
//   const dueTime = formatTime12(task?.dueTime);
//   const dueDate = formatDate(task?.dueDate);

//   // ============================================================
//   // GET JWT TOKEN
//   // ============================================================
//   const getToken = async () => {
//     try {
//       const token = await AsyncStorage.getItem('token');

//       if (!token) {
//         Alert.alert(
//           'Session Expired',
//           'Please login again.',
//           [
//             {
//               text: 'OK',
//               onPress: () => goToLogin(navigation),
//             },
//           ]
//         );
//         return null;
//       }

//       return token;
//     } catch (error) {
//       console.log('Get Token Error:', error);
//       return null;
//     }
//   };

//   // ============================================================
//   // MARK AS DONE
//   //
//   // POST /api/Task/{id}/done
//   // ============================================================
//   const handleMarkDone = async () => {
//     if (!task?.id) {
//       navigation.goBack();
//       return;
//     }

//     try {
//       setLoading(true);

//       const token = await getToken();
//       if (!token) {
//         return;
//       }

//       const response = await fetch(
//         `${BASE_URL}/Task/${task.id}/done`,
//         {
//           method: 'POST',
//           headers: {
//             Accept: 'application/json',
//             Authorization: `Bearer ${token}`,
//           },
//         }
//       );

//       const data = await response.json().catch(() => ({}));
//       console.log('Mark Done Response:', data);

//       if (response.status === 401) {
//         Alert.alert(
//           'Session Expired',
//           'Please login again.',
//           [
//             {
//               text: 'OK',
//               onPress: () => goToLogin(navigation),
//             },
//           ]
//         );
//         return;
//       }

//       if (!response.ok || !data?.success) {
//         throw new Error(data?.message || 'Failed to complete task');
//       }

//       Alert.alert(
//         '✅ Task Completed!',
//         `"${taskTitle}" has been marked as done.`,
//         [
//           {
//             text: 'OK',
//             onPress: () => navigation.goBack(),
//           },
//         ]
//       );
//     } catch (error) {
//       console.log('Mark Done Error:', error);
//       Alert.alert(
//         'Error',
//         error?.message || 'Unable to connect to the server.'
//       );
//     } finally {
//       setLoading(false);
//     }
//   };

//   // ============================================================
//   // SNOOZE
//   //
//   // POST /api/Task/{id}/snooze  { minutesToSnooze }
//   //
//   // The backend MOVES the task time forward by N minutes and the
//   // reminder pops again at the new time.
//   // ============================================================
//   const doSnooze = async minutes => {
//     if (!task?.id) {
//       navigation.goBack();
//       return;
//     }

//     try {
//       setLoading(true);

//       const token = await getToken();
//       if (!token) {
//         return;
//       }

//       const response = await fetch(
//         `${BASE_URL}/Task/${task.id}/snooze`,
//         {
//           method: 'POST',
//           headers: {
//             Accept: 'application/json',
//             Authorization: `Bearer ${token}`,
//           },
//           body: JSON.stringify({ minutesToSnooze: minutes }),
//         }
//       );

//       const data = await response.json().catch(() => ({}));
//       console.log('Snooze Response:', data);

//       if (response.status === 401) {
//         Alert.alert(
//           'Session Expired',
//           'Please login again.',
//           [
//             {
//               text: 'OK',
//               onPress: () => goToLogin(navigation),
//             },
//           ]
//         );
//         return;
//       }

//       if (!response.ok || !data?.success) {
//         throw new Error(data?.message || 'Failed to snooze task');
//       }

//       // Let the scheduler show the alarm again at the NEW time.
//       await onTaskSnoozed(task.id);

//       Alert.alert(
//         '⏰ Snoozed',
//         `The task time has moved ${minutes} minutes. The reminder will show again at the new time.`,
//         [
//           {
//             text: 'OK',
//             onPress: () => navigation.goBack(),
//           },
//         ]
//       );
//     } catch (error) {
//       console.log('Snooze Error:', error);
//       Alert.alert(
//         'Error',
//         error?.message || 'Unable to connect to the server.'
//       );
//     } finally {
//       setLoading(false);
//     }
//   };

//   const handleSnooze = () => {
//     Alert.alert(
//       'Snooze Reminder',
//       'Move the task time forward by how many minutes?',
//       [
//         { text: 'Cancel', style: 'cancel' },
//         { text: '5 min', onPress: () => doSnooze(5) },
//         { text: '10 min', onPress: () => doSnooze(10) },
//         { text: '15 min', onPress: () => doSnooze(15) },
//       ]
//     );
//   };

//   // ============================================================
//   // MAIN RENDER
//   // ============================================================
//   return (
//     <SafeAreaView style={[styles.safeArea, { backgroundColor: bgColor }]}>
//       <StatusBar barStyle="light-content" backgroundColor="#B45309" />

//       <ScrollView
//         showsVerticalScrollIndicator={false}
//         contentContainerStyle={styles.scrollContainer}
//       >
//         {/* ======================================================
//             ALARM HERO
//             ====================================================== */}
//         <View
//           style={[
//             styles.alarmHero,
//             {
//               backgroundColor: isAdvance ? '#B45309' : '#B91C1C',
//             },
//           ]}
//         >
//           <View style={styles.alarmIconCircle}>
//             <Icon
//               name={isAdvance ? 'alarm-outline' : 'notifications-outline'}
//               size={54}
//               color="#FFFFFF"
//             />
//           </View>

//           <Text style={styles.alarmHeadline}>
//             {isAdvance ? '30 MINUTES LEFT' : "IT'S TIME"}
//           </Text>

//           <Text style={styles.alarmSub}>
//             {isAdvance
//               ? `Perform this task at ${dueTime || 'the due time'}`
//               : 'Perform this task now'}
//           </Text>
//         </View>

//         {/* ======================================================
//             TASK CARD
//             ====================================================== */}
//         <View style={[styles.card, { backgroundColor: cardBg }]}>
//           <Text style={[styles.taskTitle, { color: textColor }]}>
//             {taskTitle}
//           </Text>

//           {task?.description ? (
//             <Text style={[styles.taskDescription, { color: subTextColor }]}>
//               {task.description}
//             </Text>
//           ) : null}

//           <View style={styles.metaRow}>
//             <Icon name="time-outline" size={17} color="#B45309" />
//             <Text style={[styles.metaText, { color: subTextColor }]}>
//               {dueDate ? `${dueDate}  •  ` : ''}
//               {dueTime || 'No time set'}
//             </Text>
//           </View>

//           {task?.createdByName ? (
//             <View style={styles.metaRow}>
//               <Icon name="person-outline" size={17} color={subTextColor} />
//               <Text style={[styles.metaText, { color: subTextColor }]}>
//                 Created by: {task.createdByName}
//               </Text>
//             </View>
//           ) : null}
//         </View>

//         {/* ======================================================
//             ACTIONS
//             ====================================================== */}
//         <TouchableOpacity
//           style={[styles.primaryBtn, loading && styles.btnDisabled]}
//           onPress={handleMarkDone}
//           disabled={loading}
//           activeOpacity={0.8}
//         >
//           {loading ? (
//             <ActivityIndicator size="small" color="#FFFFFF" />
//           ) : (
//             <View style={styles.btnContent}>
//               <Icon
//                 name="checkmark-circle-outline"
//                 size={20}
//                 color="#FFFFFF"
//                 style={styles.btnIcon}
//               />
//               <Text style={styles.primaryText}>MARK AS DONE</Text>
//             </View>
//           )}
//         </TouchableOpacity>

//         <TouchableOpacity
//           style={[styles.snoozeBtn, { backgroundColor: cardBg }]}
//           onPress={handleSnooze}
//           disabled={loading}
//           activeOpacity={0.8}
//         >
//           <View style={styles.btnContent}>
//             <Icon
//               name="alarm-outline"
//               size={20}
//               color={textColor}
//               style={styles.btnIcon}
//             />
//             <Text style={[styles.snoozeText, { color: textColor }]}>
//               SNOOZE
//             </Text>
//           </View>
//         </TouchableOpacity>

//         <TouchableOpacity
//           style={styles.dismissBtn}
//           onPress={() => navigation.goBack()}
//           disabled={loading}
//           activeOpacity={0.7}
//         >
//           <Text style={[styles.dismissText, { color: subTextColor }]}>
//             DISMISS
//           </Text>
//         </TouchableOpacity>

//         <View style={{ height: 24 }} />
//       </ScrollView>
//     </SafeAreaView>
//   );
// };

// export default ReminderAlarmScreen;

// // ============================================================
// // STYLES
// // ============================================================
// const styles = StyleSheet.create({
//   safeArea: {
//     flex: 1,
//     backgroundColor: '#F4F6F9',
//   },

//   scrollContainer: {
//     paddingHorizontal: 18,
//     paddingTop: 18,
//     paddingBottom: 24,
//   },

//   // ==================
//   // ALARM HERO
//   // ==================
//   alarmHero: {
//     alignItems: 'center',
//     paddingVertical: 34,
//     paddingHorizontal: 20,
//     borderRadius: 20,
//     marginBottom: 18,
//   },

//   alarmIconCircle: {
//     width: 104,
//     height: 104,
//     borderRadius: 52,
//     backgroundColor: 'rgba(255, 255, 255, 0.18)',
//     alignItems: 'center',
//     justifyContent: 'center',
//     marginBottom: 18,
//   },

//   alarmHeadline: {
//     color: '#FFFFFF',
//     fontSize: 24,
//     fontWeight: '800',
//     letterSpacing: 0.5,
//     textAlign: 'center',
//     marginBottom: 8,
//   },

//   alarmSub: {
//     color: 'rgba(255, 255, 255, 0.9)',
//     fontSize: 14,
//     textAlign: 'center',
//   },

//   // ==================
//   // TASK CARD
//   // ==================
//   card: {
//     borderRadius: 16,
//     padding: 18,
//     marginBottom: 20,
//   },

//   taskTitle: {
//     fontSize: 19,
//     fontWeight: '700',
//     marginBottom: 8,
//   },

//   taskDescription: {
//     fontSize: 13,
//     lineHeight: 20,
//     marginBottom: 12,
//   },

//   metaRow: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     marginTop: 8,
//     gap: 8,
//   },

//   metaText: {
//     fontSize: 13,
//   },

//   // ==================
//   // BUTTONS
//   // ==================
//   primaryBtn: {
//     backgroundColor: '#16A34A',
//     paddingVertical: 16,
//     borderRadius: 14,
//     alignItems: 'center',
//     justifyContent: 'center',
//     marginBottom: 12,
//   },

//   snoozeBtn: {
//     paddingVertical: 16,
//     borderRadius: 14,
//     borderWidth: 1,
//     borderColor: 'rgba(148, 163, 184, 0.35)',
//     alignItems: 'center',
//     justifyContent: 'center',
//     marginBottom: 12,
//   },

//   dismissBtn: {
//     paddingVertical: 14,
//     alignItems: 'center',
//     justifyContent: 'center',
//   },

//   btnContent: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     justifyContent: 'center',
//   },

//   btnIcon: {
//     marginRight: 8,
//   },

//   primaryText: {
//     color: '#FFFFFF',
//     fontSize: 15,
//     fontWeight: '700',
//     letterSpacing: 0.3,
//   },

//   snoozeText: {
//     fontSize: 15,
//     fontWeight: '700',
//     letterSpacing: 0.3,
//   },

//   dismissText: {
//     fontSize: 14,
//     fontWeight: '600',
//     letterSpacing: 0.3,
//   },

//   btnDisabled: {
//     opacity: 0.7,
//   },
// });