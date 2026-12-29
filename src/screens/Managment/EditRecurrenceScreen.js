import { pktNowWall } from '../../utils/appTime';
import React, { useCallback, useEffect, useState } from 'react';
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
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../../context/ThemeContext';
import { apiClient } from '../../utils/apiClient';
import {
  describeRecurrence,
  recurrenceIsValid,
  recurrenceStateFromApi,
  recurrenceValidationMessage,
} from '../../utils/recurrence';
import RecurrencePicker from '../../components/RecurrencePicker';

// ============================================================
// EDIT RECURRENCE
//
// Opened from the task details screen for a task that belongs to a
// recurring series. Manages the RULE only:
//   * change the schedule          -> PUT    api/Task/recurrence/{id}
//   * stop it                      -> POST   api/Task/recurrence/{id}/stop
//   * switch it back on            -> POST   api/Task/recurrence/{id}/resume
//   * read every occurrence        -> GET    api/Task/recurrence/{id}/history
//
// Completed occurrences are never touched by anything on this screen.
// ============================================================

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatDate = value => {
  if (!value) return 'Not scheduled';
  const parts = String(value).split('-');
  if (parts.length !== 3) return String(value);
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
};

const formatTime = value => (value ? String(value).slice(0, 5) : '');

const STATUS_STYLES = {
  Done: { bg: '#DCFCE7', fg: '#047857' },
  Pending: { bg: '#DBEAFE', fg: '#1D4ED8' },
  Snoozed: { bg: '#EDE9FE', fg: '#6D28D9' },
  Cancelled: { bg: '#F1F5F9', fg: '#475569' },
  Ignored: { bg: '#FEF3C7', fg: '#B45309' },
};

const EditRecurrenceScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();

  const seriesId = route?.params?.seriesId ?? route?.params?.task?.recurrence?.seriesId ?? null;

  const text = theme.text || '#0F172A';
  const muted = theme.subText || '#64748B';
  const primary = theme.primary || '#0284C7';
  const border = theme.border || '#D8E1EA';
  const surface = theme.card || '#FFFFFF';

  const [series, setSeries] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [working, setWorking] = useState(false);
  const [recurrence, setRecurrence] = useState({ type: 'none', days: [], dayOfMonth: 1 });
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadSeries = useCallback(async () => {
    if (!seriesId) {
      setError('This task is not part of a recurring series.');
      setLoading(false);
      return;
    }

    try {
      setError('');
      const response = await apiClient(`/Task/recurrence/${seriesId}`);

      if (!response?.success || !response?.data) {
        throw new Error('Recurring task could not be loaded.');
      }

      setSeries(response.data);
      setRecurrence(
        recurrenceStateFromApi(response.data, pktNowWall())
      );
    } catch (failure) {
      setError(failure.message || 'Recurring task could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [seriesId]);

  const loadHistory = useCallback(async () => {
    if (!seriesId) return;

    try {
      setHistoryLoading(true);
      const response = await apiClient(`/Task/recurrence/${seriesId}/history`);
      setHistory(Array.isArray(response?.data) ? response.data : []);
    } catch (failure) {
      // History is informational — a failure must not block the screen.
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [seriesId]);

  useEffect(() => {
    loadSeries();
  }, [loadSeries]);

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [loadHistory])
  );

  const canManage = series?.canManage !== false;

  const saveChanges = async () => {
    if (saving || !canManage) return;

    if (!recurrenceIsValid(recurrence)) {
      Alert.alert('Complete the repeat options', recurrenceValidationMessage(recurrence));
      return;
    }

    try {
      setSaving(true);

      const body = {
        recurrenceType: recurrence.type,
        title: series?.title,
        description: series?.descriptionText,
        dueTime: series?.isTimeBased ? formatTime(series?.dueTime) || null : null,
      };

      if (recurrence.type === 'Weekly') body.daysOfWeek = recurrence.days;
      if (recurrence.type === 'Monthly') body.dayOfMonth = recurrence.dayOfMonth;

      const response = await apiClient(`/Task/recurrence/${seriesId}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });

      if (!response?.success) {
        throw new Error(response?.message || 'Recurrence could not be updated.');
      }

      Alert.alert('Recurrence updated', response.message || 'Future occurrences follow the new schedule.', [
        { text: 'OK', onPress: () => { loadSeries(); loadHistory(); } },
      ]);
    } catch (failure) {
      Alert.alert('Could not update recurrence', failure.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const stopRecurrence = () => {
    if (!canManage || working) return;

    Alert.alert(
      'Stop Recurrence',
      'No new occurrences will be created. Completed and pending tasks stay exactly as they are — nothing is deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Stop',
          style: 'destructive',
          onPress: async () => {
            try {
              setWorking(true);
              const response = await apiClient(`/Task/recurrence/${seriesId}/stop`, { method: 'POST' });
              if (!response?.success) throw new Error(response?.message || 'Recurrence could not be stopped.');
              await loadSeries();
              Alert.alert('Recurrence stopped', response.message || 'No further occurrences will be created.');
            } catch (failure) {
              Alert.alert('Could not stop recurrence', failure.message || 'Please try again.');
            } finally {
              setWorking(false);
            }
          },
        },
      ]
    );
  };

  const resumeRecurrence = () => {
    if (!canManage || working) return;

    Alert.alert(
      'Resume Recurrence',
      'The schedule continues from the next valid date. Nothing is duplicated.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Resume',
          onPress: async () => {
            try {
              setWorking(true);
              const response = await apiClient(`/Task/recurrence/${seriesId}/resume`, { method: 'POST' });
              if (!response?.success) throw new Error(response?.message || 'Recurrence could not be resumed.');
              await loadSeries();
              await loadHistory();
              Alert.alert('Recurrence resumed', response.message || 'The schedule is active again.');
            } catch (failure) {
              Alert.alert('Could not resume recurrence', failure.message || 'Please try again.');
            } finally {
              setWorking(false);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg || '#F1F5F9' }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={theme.bg || '#F1F5F9'} />

      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Go back" style={styles.back}>
          <Icon name="arrow-back" size={24} color={text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={[styles.heading, { color: text }]}>Edit Recurrence</Text>
          <Text style={[styles.subheading, { color: muted }]}>Repeating task schedule</Text>
        </View>
        <Icon name="repeat" size={23} color={primary} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={primary} />
            <Text style={[styles.helper, { color: muted, marginTop: 10 }]}>Loading recurrence...</Text>
          </View>
        ) : error ? (
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={styles.error}>{error}</Text>
            <TouchableOpacity onPress={() => { setLoading(true); loadSeries(); }}>
              <Text style={[styles.link, { color: primary }]}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* ---------------- summary ---------------- */}
            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <Text style={[styles.title, { color: text }]}>{series?.title || 'Recurring task'}</Text>

              <View style={styles.summaryRow}>
                <View style={[styles.badge, series?.isActive ? styles.badgeActive : styles.badgeStopped]}>
                  <Icon
                    name={series?.isActive ? 'repeat' : 'pause-circle-outline'}
                    size={12}
                    color={series?.isActive ? '#047857' : '#B45309'}
                  />
                  <Text style={[styles.badgeText, { color: series?.isActive ? '#047857' : '#B45309' }]}>
                    {series?.isActive ? 'Active' : 'Stopped'}
                  </Text>
                </View>
                {series?.isTimeBased && series?.dueTime ? (
                  <View style={[styles.badge, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                    <Icon name="time-outline" size={12} color={muted} />
                    <Text style={[styles.badgeText, { color: muted }]}>{formatTime(series.dueTime)}</Text>
                  </View>
                ) : null}
              </View>

              <Text style={[styles.description, { color: text }]}>
                {describeRecurrence(
                  {
                    recurrenceType: series?.recurrenceType,
                    daysOfWeek: series?.daysOfWeek,
                    dayOfMonth: series?.dayOfMonth,
                    description: series?.description,
                    isActive: true,
                  },
                  { includeStopped: false }
                )}
              </Text>

              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, { color: muted }]}>Started</Text>
                <Text style={[styles.metaValue, { color: text }]}>{formatDate(series?.startDate)}</Text>
              </View>

              {series?.isActive ? (
                <View style={styles.metaRow}>
                  <Text style={[styles.metaLabel, { color: muted }]}>Next occurrence</Text>
                  <Text style={[styles.metaValue, { color: text }]}>
                    {formatDate(series?.nextOccurrenceDate)}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* ---------------- the rule ---------------- */}
            {canManage ? (
              <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
                <RecurrencePicker value={recurrence} onChange={setRecurrence} date={pktNowWall()} />

                <TouchableOpacity
                  testID="save-recurrence"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saving || !recurrenceIsValid(recurrence) }}
                  disabled={saving || !recurrenceIsValid(recurrence)}
                  onPress={saveChanges}
                  style={[
                    styles.primaryButton,
                    { backgroundColor: saving || !recurrenceIsValid(recurrence) ? (isDark ? '#475569' : '#94A3B8') : primary },
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Icon name="save-outline" size={19} color="#FFFFFF" />
                  )}
                  <Text style={styles.primaryButtonText}>{saving ? 'Saving...' : 'Save recurrence'}</Text>
                </TouchableOpacity>

                <Text style={[styles.helper, { color: muted, marginTop: 12 }]}>
                  Changes apply to future occurrences. Tasks that are already completed keep their
                  original title, date and history.
                </Text>
              </View>
            ) : (
              <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
                <Text style={[styles.helper, { color: muted }]}>
                  Only the task owner or a member of this group can change this recurrence.
                </Text>
              </View>
            )}

            {/* ---------------- stop / resume ---------------- */}
            {canManage ? (
              series?.isActive ? (
                <TouchableOpacity
                  testID="stop-recurrence"
                  accessibilityRole="button"
                  disabled={working}
                  onPress={stopRecurrence}
                  style={[styles.secondaryButton, { borderColor: '#FCA5A5', backgroundColor: isDark ? '#3F1D1D' : '#FEF2F2' }]}
                >
                  {working ? <ActivityIndicator color="#B91C1C" /> : <Icon name="pause-circle-outline" size={19} color="#B91C1C" />}
                  <Text style={[styles.secondaryButtonText, { color: '#B91C1C' }]}>Stop Recurrence</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  testID="resume-recurrence"
                  accessibilityRole="button"
                  disabled={working}
                  onPress={resumeRecurrence}
                  style={[styles.secondaryButton, { borderColor: '#86EFAC', backgroundColor: isDark ? '#14321F' : '#F0FDF4' }]}
                >
                  {working ? <ActivityIndicator color="#047857" /> : <Icon name="play-circle-outline" size={19} color="#047857" />}
                  <Text style={[styles.secondaryButtonText, { color: '#047857' }]}>Resume Recurrence</Text>
                </TouchableOpacity>
              )
            ) : null}

            {/* ---------------- history ---------------- */}
            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <Text style={[styles.sectionLabel, { color: muted }]}>OCCURRENCES</Text>

              {historyLoading ? <ActivityIndicator color={primary} /> : null}

              {!historyLoading && history.length === 0 ? (
                <Text style={[styles.helper, { color: muted }]}>No occurrences yet.</Text>
              ) : null}

              {history.map(item => {
                const statusStyle = STATUS_STYLES[item.status] || { bg: '#F1F5F9', fg: '#475569' };

                return (
                  <TouchableOpacity
                    key={item.id}
                    onPress={() =>
                      navigation.navigate('TaskOverviewScreen', {
                        task: { id: item.id, title: item.title, dueDate: item.dueDate },
                      })
                    }
                    style={[styles.historyRow, { borderColor: border }]}
                  >
                    <View style={styles.historyCopy}>
                      <Text style={[styles.historyDate, { color: text }]}>
                        {formatDate(item.occurrenceDate || item.dueDate)}
                        {item.isTimeBased && item.dueTime ? `  ·  ${formatTime(item.dueTime)}` : ''}
                      </Text>
                      <Text style={[styles.historyTitle, { color: muted }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </View>
                    <View style={[styles.statusChip, { backgroundColor: statusStyle.bg }]}>
                      <Text style={[styles.statusChipText, { color: statusStyle.fg }]}>{item.status}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    gap: 12,
  },
  back: { paddingVertical: 8, paddingRight: 10 },
  headerCopy: { flex: 1 },
  heading: { fontSize: 21, fontWeight: '800' },
  subheading: { fontSize: 12, marginTop: 2 },
  content: { padding: 16, paddingBottom: 40, width: '100%', maxWidth: 720, alignSelf: 'center', gap: 14 },
  card: { padding: 18, borderRadius: 16, borderWidth: 1 },
  center: { alignItems: 'center', paddingVertical: 40 },
  title: { fontSize: 17, fontWeight: '800', marginBottom: 10 },
  summaryRow: { flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  badgeActive: { backgroundColor: '#DCFCE7' },
  badgeStopped: { backgroundColor: '#FEF3C7' },
  badgeText: { fontSize: 11, fontWeight: '800' },
  description: { fontSize: 15, fontWeight: '700', lineHeight: 21, marginBottom: 14 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  metaLabel: { fontSize: 12, fontWeight: '600' },
  metaValue: { fontSize: 12, fontWeight: '700' },
  primaryButton: {
    marginTop: 16,
    minHeight: 50,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secondaryButton: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  secondaryButtonText: { fontSize: 14, fontWeight: '800' },
  sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginBottom: 10 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  historyCopy: { flex: 1 },
  historyDate: { fontSize: 13, fontWeight: '700' },
  historyTitle: { fontSize: 11, marginTop: 2 },
  statusChip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  statusChipText: { fontSize: 10, fontWeight: '800' },
  helper: { fontSize: 12, lineHeight: 18 },
  error: { color: '#DC2626', fontSize: 13, lineHeight: 19 },
  link: { fontSize: 13, fontWeight: '700', paddingVertical: 10 },
});

export default EditRecurrenceScreen;