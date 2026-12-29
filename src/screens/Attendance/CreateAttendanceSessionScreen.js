import { pktNowWall, pktTodayString, instantFromWallDate, APP_UTC_OFFSET_MINUTES } from '../../utils/appTime';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../../context/ThemeContext';
import { useCurrentLocation } from '../../context/LocationContext';
import { apiClient } from '../../utils/apiClient';
import { dateOnlyString } from '../../utils/taskDates';
import { formatCoordinates } from '../../services/location';
import { setPickerDraft, takePickedLocation } from '../../services/locationPicker';
import {
  ATTENDANCE_RADII,
  createAttendanceSession,
  getAttendanceDashboard,
  updateAttendanceSession,
  formatAttendanceDate,
  formatWallTime,
} from '../../services/attendance';

/**
 * Create / edit a Group Attendance session.
 *
 * Reuses existing pieces instead of inventing new ones:
 *  - members: GET /Managment/group/{id}/members (same shape AddTaskForm uses)
 *  - map:     LocationPickerScreen via the locationPicker hand-off store
 *  - GPS:     useCurrentLocation() from LocationContext (same as LocationCard)
 *  - dates:   DateTimePicker + dateOnlyString (wall-clock, like tasks)
 *
 * The schedule is sent as local date + HH:mm:ss plus the device UTC
 * offset; the server converts that to the UTC window it validates
 * check-ins against. Radius choices are the attendance set
 * (100/200/300/500 m) — wider than the task geofence chips on purpose.
 */
const timeString = date => {
  const d = new Date(date);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;
};

const CreateAttendanceSessionScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const { capture, capturing } = useCurrentLocation();

  const groupId = route?.params?.groupId ?? route?.params?.session?.groupId ?? null;
  const groupName = route?.params?.groupName || route?.params?.session?.groupName || 'Group';
  const editing = route?.params?.session || null;
  const isEdit = Boolean(editing?.id);

  const colors = {
    bg: theme.bg || (isDark ? '#1E1E1E' : '#B7C9DB'),
    card: theme.card || (isDark ? '#2C2C2C' : '#EDEDED'),
    text: theme.text || (isDark ? '#FFFFFF' : '#000000'),
    muted: isDark ? '#94A3B8' : '#475569',
    border: isDark ? '#334155' : '#CBD5E1',
    primary: '#2563EB',
    inputBg: isDark ? '#111827' : '#FFFFFF',
  };

  const [title, setTitle] = useState(editing?.title || '');
  const [locationName, setLocationName] = useState(editing?.locationName || '');
  const [latitude, setLatitude] = useState(editing?.latitude ?? null);
  const [longitude, setLongitude] = useState(editing?.longitude ?? null);
  const [radius, setRadius] = useState(editing?.radiusMeters || 200);

  const [date, setDate] = useState(() => {
    if (editing?.attendanceDate) {
      const parsed = new Date(`${editing.attendanceDate}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return pktNowWall();
  });
  const [startTime, setStartTime] = useState(() => {
    if (editing?.startTime) {
      const parsed = new Date(`${editing.attendanceDate || pktTodayString()}T${editing.startTime}`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    const next = pktNowWall();
    next.setMinutes(next.getMinutes() >= 30 ? 60 : 30, 0, 0);
    return next;
  });
  const [endTime, setEndTime] = useState(() => {
    if (editing?.endTime) {
      const parsed = new Date(`${editing.attendanceDate || pktTodayString()}T${editing.endTime}`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    const end = pktNowWall();
    end.setMinutes(end.getMinutes() >= 30 ? 60 : 30, 0, 0);
    end.setHours(end.getHours() + 2);
    return end;
  });
  const [lateGrace, setLateGrace] = useState(String(editing?.lateGraceMinutes ?? 10));
  const [earlyGrace, setEarlyGrace] = useState(String(editing?.earlyDepartureGraceMinutes ?? 10));
  const [picker, setPicker] = useState(null);
  const [saving, setSaving] = useState(false);

  const [members, setMembers] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState('');

  const loadMembers = useCallback(async () => {
    if (!groupId) return;
    setMembersLoading(true);
    try {
      const response = await apiClient(`/Managment/group/${encodeURIComponent(groupId)}/members`);
      const list = Array.isArray(response?.data?.members) ? response.data.members : [];
      const registered = list.filter(
        m => m.isRegistered !== false && Number(m.userId) > 0,
      );
      setMembers(registered);
      setMembersError('');
      if (!isEdit) {
        setSelectedIds(registered.map(m => Number(m.userId)));
      }
    } catch (failure) {
      setMembersError(failure.message || 'Group members could not be loaded.');
    } finally {
      setMembersLoading(false);
    }
  }, [groupId, isEdit]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  // Edit mode: preselect exactly the members currently on the session.
  useEffect(() => {
    if (!isEdit) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await getAttendanceDashboard(editing.id);
        const records = response?.data?.records || [];
        if (!cancelled && records.length) {
          setSelectedIds(records.map(r => Number(r.userId)));
        }
      } catch {
        // Editing still works without the preselect; schedule fields are prefilled.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editing?.id, isEdit]);

  // Collect a map-picked location when returning from LocationPickerScreen.
  useFocusEffect(
    useCallback(() => {
      const picked = takePickedLocation();
      if (picked && picked.source === 'map') {
        setLatitude(Number(picked.latitude));
        setLongitude(Number(picked.longitude));
        if (ATTENDANCE_RADII.includes(Number(picked.geofenceRadiusMeters))) {
          setRadius(Number(picked.geofenceRadiusMeters));
        }
      }
    }, []),
  );

  const handleUseCurrentGps = async () => {
    const fix = await capture();
    if (!fix) {
      Alert.alert(
        'Location unavailable',
        'Could not read your current GPS location. Check location permission/GPS, or pick the place on the map instead.',
      );
      return;
    }
    setLatitude(Number(fix.latitude));
    setLongitude(Number(fix.longitude));
  };

  const handlePickOnMap = () => {
    setPickerDraft({
      latitude,
      longitude,
      geofenceRadiusMeters: radius,
    });
    navigation.navigate('LocationPickerScreen');
  };

  const toggleMember = userId => {
    setSelectedIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId],
    );
  };

  const onPickerChange = (event, value) => {
    if (Platform.OS !== 'ios') setPicker(null);
    if (!value) return;
    if (picker === 'date') setDate(value);
    else if (picker === 'start') setStartTime(value);
    else if (picker === 'end') setEndTime(value);
  };

  const validate = () => {
    if (!title.trim()) return 'Please enter an attendance session title.';
    if (!locationName.trim()) return 'Please enter the location name (for example: University FYP Laboratory).';
    if (latitude == null || longitude == null || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude)))
      return 'Please select the attendance location — use current GPS or pick it on the map.';
    if (timeString(endTime) <= timeString(startTime)) return 'End time must be later than start time.';
    const lg = Number(lateGrace);
    const eg = Number(earlyGrace);
    if (!Number.isFinite(lg) || lg < 0 || lg > 480) return 'Late grace period must be between 0 and 480 minutes.';
    if (!Number.isFinite(eg) || eg < 0 || eg > 480) return 'Early departure grace period must be between 0 and 480 minutes.';
    if (!isEdit && selectedIds.length === 0) return 'Select at least one group member for this session.';
    const endDate = new Date(date);
    endDate.setHours(endTime.getHours(), endTime.getMinutes(), 0, 0);
    if (!isEdit && instantFromWallDate(endDate).getTime() <= Date.now()) return 'This session would already have ended. Choose a future date/time.';
    return null;
  };

  const handleSave = async () => {
    const problem = validate();
    if (problem) {
      Alert.alert('Check the session', problem);
      return;
    }
    if (saving) return;
    setSaving(true);
    const payload = {
      groupId: Number(groupId),
      title: title.trim(),
      locationName: locationName.trim(),
      latitude: Number(latitude),
      longitude: Number(longitude),
      radiusMeters: Number(radius),
      attendanceDate: dateOnlyString(date),
      startTime: timeString(startTime),
      endTime: timeString(endTime),
      lateGraceMinutes: Number(lateGrace),
      earlyDepartureGraceMinutes: Number(earlyGrace),
      utcOffsetMinutes: APP_UTC_OFFSET_MINUTES,
      memberUserIds: selectedIds,
    };
    try {
      if (isEdit) {
        await updateAttendanceSession(editing.id, payload);
        Alert.alert('Session updated', `"${payload.title}" has been updated.`);
      } else {
        await createAttendanceSession(payload);
        Alert.alert('Session created', `"${payload.title}" is scheduled. Members have been notified.`);
      }
      navigation.goBack();
    } catch (failure) {
      Alert.alert(isEdit ? 'Could not update session' : 'Could not create session', failure.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const hasPlace = latitude != null && longitude != null;
  const inputStyle = [styles.input, { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text }];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTitles}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            {isEdit ? 'Edit Attendance Session' : 'Create Attendance Session'}
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.muted }]} numberOfLines={1}>
            {groupName}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.label, { color: colors.text }]}>Session title *</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. FYP Laboratory Attendance"
          placeholderTextColor={colors.muted}
          style={inputStyle}
          maxLength={200}
        />

        <Text style={[styles.label, { color: colors.text }]}>Location name *</Text>
        <TextInput
          value={locationName}
          onChangeText={setLocationName}
          placeholder="e.g. University FYP Laboratory"
          placeholderTextColor={colors.muted}
          style={inputStyle}
          maxLength={200}
        />

        <Text style={[styles.label, { color: colors.text }]}>Attendance location *</Text>
        <View style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.locationText, { color: hasPlace ? colors.text : colors.muted }]}>
            {hasPlace
              ? `${locationName.trim() || 'Selected place'} — ${formatCoordinates(latitude, longitude)}`
              : 'No location selected yet'}
          </Text>
          <View style={styles.locationActions}>
            <TouchableOpacity
              onPress={handleUseCurrentGps}
              disabled={capturing}
              style={[styles.smallButton, { borderColor: colors.primary }]}
            >
              {capturing ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Icon name="navigate-outline" size={17} color={colors.primary} />
              )}
              <Text style={[styles.smallButtonText, { color: colors.primary }]}>CURRENT GPS</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handlePickOnMap} style={[styles.smallButton, { borderColor: colors.primary }]}>
              <Icon name="map-outline" size={17} color={colors.primary} />
              <Text style={[styles.smallButtonText, { color: colors.primary }]}>PICK ON MAP</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={[styles.label, { color: colors.text }]}>Attendance radius</Text>
        <View style={styles.chipRow}>
          {ATTENDANCE_RADII.map(option => {
            const selected = option === Number(radius);
            return (
              <TouchableOpacity
                key={option}
                onPress={() => setRadius(option)}
                style={[
                  styles.chip,
                  { borderColor: colors.border, backgroundColor: colors.card },
                  selected && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
              >
                <Text style={[styles.chipText, { color: selected ? '#FFFFFF' : colors.text }]}>
                  {option} m
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { color: colors.text }]}>Date & time</Text>
        <View style={styles.timeRow}>
          <TouchableOpacity
            onPress={() => setPicker('date')}
            style={[styles.timeField, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Icon name="calendar-outline" size={17} color={colors.primary} />
            <Text style={[styles.timeFieldText, { color: colors.text }]}>
              {formatAttendanceDate(dateOnlyString(date))}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.timeRow}>
          <TouchableOpacity
            onPress={() => setPicker('start')}
            style={[styles.timeField, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Icon name="time-outline" size={17} color={colors.primary} />
            <Text style={[styles.timeFieldText, { color: colors.text }]}>
              Start {formatWallTime(timeString(startTime))}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setPicker('end')}
            style={[styles.timeField, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Icon name="time-outline" size={17} color={colors.primary} />
            <Text style={[styles.timeFieldText, { color: colors.text }]}>
              End {formatWallTime(timeString(endTime))}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.graceRow}>
          <View style={styles.graceField}>
            <Text style={[styles.label, { color: colors.text }]}>Late grace (minutes)</Text>
            <TextInput
              value={lateGrace}
              onChangeText={setLateGrace}
              keyboardType="number-pad"
              placeholder="10"
              placeholderTextColor={colors.muted}
              style={inputStyle}
            />
            <Text style={[styles.hint, { color: colors.muted }]}>
              Check-in after start + grace counts as Late.
            </Text>
          </View>
          <View style={styles.graceField}>
            <Text style={[styles.label, { color: colors.text }]}>Early departure grace (minutes)</Text>
            <TextInput
              value={earlyGrace}
              onChangeText={setEarlyGrace}
              keyboardType="number-pad"
              placeholder="10"
              placeholderTextColor={colors.muted}
              style={inputStyle}
            />
            <Text style={[styles.hint, { color: colors.muted }]}>
              Leaving before end − grace counts as Left Early.
            </Text>
          </View>
        </View>

        <Text style={[styles.label, { color: colors.text }]}>
          Members required to attend ({selectedIds.length} selected)
        </Text>
        {membersLoading ? (
          <ActivityIndicator color={colors.primary} style={styles.membersLoading} />
        ) : membersError ? (
          <Text style={[styles.errorText, { color: '#DC2626' }]}>{membersError}</Text>
        ) : members.length === 0 ? (
          <Text style={[styles.hint, { color: colors.muted }]}>
            No registered members found in this group. Registered members can check in with their accounts.
          </Text>
        ) : (
          members.map(member => {
            const userId = Number(member.userId);
            const selected = selectedIds.includes(userId);
            return (
              <TouchableOpacity
                key={member.id ?? userId}
                activeOpacity={0.8}
                onPress={() => toggleMember(userId)}
                style={[styles.memberRow, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <Icon
                  name={selected ? 'checkbox-outline' : 'square-outline'}
                  size={22}
                  color={selected ? colors.primary : colors.muted}
                />
                <View style={styles.memberInfo}>
                  <Text style={[styles.memberName, { color: colors.text }]} numberOfLines={1}>
                    {member.name}
                  </Text>
                  {!!member.role && (
                    <Text style={[styles.memberRole, { color: colors.muted }]}>{member.role}</Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          })
        )}

        {picker && (
          <View style={styles.pickerWrap}>
            <DateTimePicker
              value={picker === 'date' ? date : picker === 'start' ? startTime : endTime}
              mode={picker === 'date' ? 'date' : 'time'}
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={onPickerChange}
            />
            {Platform.OS === 'ios' && (
              <TouchableOpacity onPress={() => setPicker(null)} style={[styles.doneButton, { backgroundColor: colors.primary }]}>
                <Text style={styles.doneButtonText}>DONE</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <TouchableOpacity
          onPress={handleSave}
          disabled={saving}
          style={[styles.saveButton, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Icon name={isEdit ? 'checkmark-outline' : 'calendar-outline'} size={20} color="#FFFFFF" />
              <Text style={styles.saveButtonText}>
                {isEdit ? 'SAVE CHANGES' : 'CREATE SESSION'}
              </Text>
            </>
          )}
        </TouchableOpacity>
        <Text style={[styles.hint, { color: colors.muted, marginBottom: 12 }]}>
          Members can only check in inside the radius during the session window. The server verifies every GPS fix.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  headerTitles: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSubtitle: { fontSize: 13, marginTop: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  label: { fontSize: 14, fontWeight: '800', marginTop: 16, marginBottom: 7 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15 },
  hint: { fontSize: 12, marginTop: 5 },
  locationCard: { borderWidth: 1, borderRadius: 14, padding: 13 },
  locationText: { fontSize: 14, fontWeight: '700' },
  locationActions: { flexDirection: 'row', gap: 10, marginTop: 11 },
  smallButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.4,
    borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8,
  },
  smallButtonText: { fontSize: 12, fontWeight: '800' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 },
  chipText: { fontSize: 13, fontWeight: '800' },
  timeRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  timeField: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12,
  },
  timeFieldText: { fontSize: 14, fontWeight: '700' },
  graceRow: { flexDirection: 'row', gap: 12 },
  graceField: { flex: 1 },
  membersLoading: { marginVertical: 14 },
  errorText: { fontSize: 13.5, fontWeight: '700', marginVertical: 8 },
  memberRow: {
    flexDirection: 'row', alignItems: 'center', gap: 11,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 8,
  },
  memberInfo: { flex: 1 },
  memberName: { fontSize: 14.5, fontWeight: '700' },
  memberRole: { fontSize: 12, marginTop: 1 },
  pickerWrap: { alignItems: 'center', marginTop: 14 },
  doneButton: { paddingHorizontal: 20, paddingVertical: 9, borderRadius: 10, marginTop: 8 },
  doneButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  saveButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 52, borderRadius: 13, marginTop: 22, marginBottom: 8,
  },
  saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', letterSpacing: 0.4 },
});

export default CreateAttendanceSessionScreen;
