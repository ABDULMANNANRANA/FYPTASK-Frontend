import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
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
import {
  getAttendanceDashboard,
  resolveAttendanceRecord,
  formatClockTime,
  formatDurationMinutes,
  statusMeta,
} from '../../services/attendance';

/**
 * Attendance Dashboard for ONE session (group administrators only —
 * the API enforces it). Shows the §8 counts (total / present / late /
 * left early / absent + attendance percentage) and every member's
 * record. Tapping a member opens their full record; Incomplete
 * records can be resolved by an administrator here.
 */
const AttendanceDashboardScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const sessionId = route?.params?.sessionId ?? null;

  const colors = {
    bg: theme.bg || (isDark ? '#1E1E1E' : '#B7C9DB'),
    card: theme.card || (isDark ? '#2C2C2C' : '#EDEDED'),
    text: theme.text || (isDark ? '#FFFFFF' : '#000000'),
    muted: isDark ? '#94A3B8' : '#475569',
    border: isDark ? '#334155' : '#CBD5E1',
    primary: '#2563EB',
    success: '#047857',
    danger: '#DC2626',
    amber: '#B45309',
  };

  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [resolving, setResolving] = useState(false);

  const load = useCallback(async () => {
    if (!sessionId) {
      setError('No attendance session was selected.');
      setLoading(false);
      return;
    }
    try {
      setError('');
      const response = await getAttendanceDashboard(sessionId);
      if (!response?.data) throw new Error('Dashboard could not be loaded.');
      setData(response.data);
      if (selected) {
        const refreshed = (response.data.records || []).find(r => r.userId === selected.userId);
        if (refreshed) setSelected(refreshed);
      }
    } catch (failure) {
      setError(failure.message || 'Dashboard could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // `selected` intentionally excluded: dashboard reload keeps the open record fresh via the find() above on next load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleResolve = record => {
    Alert.alert(
      'Resolve incomplete record?',
      `${record.memberName} checked in but never checked out. This records their check-out at the session end time and recalculates their duration and status.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'RESOLVE',
          onPress: async () => {
            if (resolving) return;
            setResolving(true);
            try {
              await resolveAttendanceRecord(sessionId, record.userId);
              Alert.alert('Resolved', `${record.memberName}'s attendance record has been resolved.`);
              setSelected(null);
              await load();
            } catch (failure) {
              Alert.alert('Could not resolve', failure.message || 'Please try again.');
            } finally {
              setResolving(false);
            }
          },
        },
      ],
    );
  };

  if (loading && !data) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.muted, marginTop: 10 }}>Loading attendance dashboard…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error && !data) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
        <View style={styles.center}>
          <Icon name="lock-closed-outline" size={42} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
          <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={styles.retryText}>GO BACK</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const records = data?.records || [];
  const stats = [
    { label: 'Total Members', value: data?.totalMembers ?? records.length, fg: colors.text },
    { label: 'Present', value: data?.presentCount ?? 0, fg: colors.success },
    { label: 'Late', value: data?.lateCount ?? 0, fg: colors.amber },
    { label: 'Left Early', value: data?.leftEarlyCount ?? 0, fg: '#C2410C' },
    { label: 'Absent', value: data?.absentCount ?? 0, fg: colors.muted },
    { label: 'Incomplete', value: data?.incompleteCount ?? 0, fg: '#6D28D9' },
  ];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTitles}>
          <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
            Attendance Dashboard
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.muted }]} numberOfLines={1}>
            {data?.session?.title} · {data?.session?.groupName}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <View style={[styles.percentCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.percentValue, { color: colors.primary }]}>
            {data?.attendancePercentage ?? 0}%
          </Text>
          <Text style={[styles.percentLabel, { color: colors.muted }]}>
            Attendance percentage for this session (Present, Late, Left Early and Incomplete count as attended)
          </Text>
        </View>

        <View style={styles.statsGrid}>
          {stats.map(stat => (
            <View key={stat.label} style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.statValue, { color: stat.fg }]}>{stat.value}</Text>
              <Text style={[styles.statLabel, { color: colors.muted }]}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {selected && (
          <View style={[styles.detailCard, { backgroundColor: colors.card, borderColor: colors.primary }]}>
            <View style={styles.detailTop}>
              <Text style={[styles.detailName, { color: colors.text }]} numberOfLines={1}>
                {selected.memberName}
              </Text>
              <TouchableOpacity onPress={() => setSelected(null)} accessibilityLabel="Close member detail">
                <Icon name="close-circle-outline" size={24} color={colors.muted} />
              </TouchableOpacity>
            </View>
            <Detail label="Status" value={selected.attendanceStatus} colors={colors} />
            <Detail label="Check-in" value={`${formatClockTime(selected.checkInTime)}${selected.isDemoCheckIn ? ' (Demo GPS)' : ''}`} colors={colors} />
            <Detail label="Check-out" value={`${formatClockTime(selected.checkOutTime)}${selected.isDemoCheckOut ? ' (Demo GPS)' : ''}`} colors={colors} />
            <Detail label="Duration" value={formatDurationMinutes(selected.totalDurationMinutes)} colors={colors} />
            <Detail label="Late / Left Early" value={`${selected.isLate ? 'Late' : '—'} · ${selected.leftEarly ? 'Left Early' : '—'}`} colors={colors} />
            <Detail label="Attendance source" value={selected.isDemoAttendance ? 'Demo GPS' : 'Real GPS'} colors={colors} />
            {selected.attendanceStatus === 'Incomplete' && (
              <TouchableOpacity
                onPress={() => handleResolve(selected)}
                disabled={resolving}
                style={[styles.resolveButton, { backgroundColor: colors.primary, opacity: resolving ? 0.6 : 1 }]}
              >
                {resolving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Icon name="checkmark-circle-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.resolveButtonText}>RESOLVE INCOMPLETE RECORD</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}

        <Text style={[styles.sectionTitle, { color: colors.text }]}>Members</Text>
        {records.length === 0 ? (
          <Text style={[styles.emptyText, { color: colors.muted }]}>
            No members were required for this session.
          </Text>
        ) : (
          records.map(record => {
            const meta = statusMeta(record.attendanceStatus);
            const isSelected = selected?.userId === record.userId;
            return (
              <TouchableOpacity
                key={record.id}
                activeOpacity={0.8}
                onPress={() => setSelected(isSelected ? null : record)}
                style={[
                  styles.memberCard,
                  { backgroundColor: colors.card, borderColor: isSelected ? colors.primary : colors.border },
                ]}
              >
                <View style={styles.memberTop}>
                  <Text style={[styles.memberName, { color: colors.text }]} numberOfLines={1}>
                    {record.memberName}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: meta.bg }]}>
                    <Text style={[styles.pillText, { color: meta.fg }]}>{record.attendanceStatus}</Text>
                  </View>
                </View>
                <Text style={[styles.memberLine, { color: colors.muted }]}>
                  In {formatClockTime(record.checkInTime)} · Out {formatClockTime(record.checkOutTime)} ·{' '}
                  {formatDurationMinutes(record.totalDurationMinutes)}
                </Text>
                <View style={styles.badgesRow}>
                  {Boolean(record.isLate) && <MiniBadge text="LATE" fg="#B45309" bg="#FEF3C7" />}
                  {Boolean(record.leftEarly) && <MiniBadge text="LEFT EARLY" fg="#C2410C" bg="#FFEDD5" />}
                  {Boolean(record.isDemoAttendance) && <MiniBadge text="DEMO GPS" fg="#B45309" bg="#FEF3C7" />}
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const Detail = ({ label, value, colors }) => (
  <View style={styles.detailRow}>
    <Text style={[styles.detailLabel, { color: colors.muted }]}>{label}</Text>
    <Text style={[styles.detailValue, { color: colors.text }]} numberOfLines={2}>{value}</Text>
  </View>
);

const MiniBadge = ({ text, fg, bg }) => (
  <View style={[styles.miniBadge, { backgroundColor: bg }]}>
    <Text style={[styles.miniBadgeText, { color: fg }]}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  errorText: { fontSize: 15, fontWeight: '700', textAlign: 'center', marginVertical: 10 },
  retryButton: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  retryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  headerTitles: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSubtitle: { fontSize: 13, marginTop: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  percentCard: { borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center', marginBottom: 12 },
  percentValue: { fontSize: 34, fontWeight: '900' },
  percentLabel: { fontSize: 12.5, textAlign: 'center', marginTop: 4, lineHeight: 17 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 4 },
  statCard: { width: '31%', flexGrow: 1, borderWidth: 1, borderRadius: 14, padding: 12, alignItems: 'center' },
  statValue: { fontSize: 22, fontWeight: '900' },
  statLabel: { fontSize: 11.5, fontWeight: '700', marginTop: 3, textAlign: 'center' },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginTop: 16, marginBottom: 10 },
  detailCard: { borderWidth: 1.5, borderRadius: 16, padding: 14, marginTop: 6 },
  detailTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  detailName: { flex: 1, fontSize: 16, fontWeight: '800', marginRight: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 4 },
  detailLabel: { fontSize: 13 },
  detailValue: { fontSize: 13.5, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  resolveButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 48, borderRadius: 12, marginTop: 12,
  },
  resolveButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  memberCard: { borderWidth: 1, borderRadius: 14, padding: 13, marginBottom: 10 },
  memberTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  memberName: { flex: 1, fontSize: 15, fontWeight: '800' },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillText: { fontSize: 11.5, fontWeight: '800' },
  memberLine: { fontSize: 12.5, marginTop: 6 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  miniBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  miniBadgeText: { fontSize: 10, fontWeight: '800' },
  emptyText: { fontSize: 14, textAlign: 'center', marginTop: 16 },
});

export default AttendanceDashboardScreen;
