import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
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
  getGroupAttendanceSessions,
  getGroupAttendanceSummary,
  formatAttendanceDate,
  formatWallTime,
  statusMeta,
} from '../../services/attendance';

/**
 * Group Attendance — session list for ONE group.
 * Opened from the Group Dashboard header. Lists scheduled / active /
 * past sessions for the group; tapping a card opens the session
 * details (where check-in, check-out and Demo GPS live). Group
 * administrators additionally get Create + Dashboard actions.
 * Personal tasks and existing group tasks are untouched by this screen.
 */
const GroupAttendanceScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const groupId = route?.params?.groupId ?? null;
  const groupName = route?.params?.groupName || 'Group';

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const colors = {
    bg: theme.bg || (isDark ? '#1E1E1E' : '#B7C9DB'),
    card: theme.card || (isDark ? '#2C2C2C' : '#EDEDED'),
    text: theme.text || (isDark ? '#FFFFFF' : '#000000'),
    muted: isDark ? '#94A3B8' : '#475569',
    border: isDark ? '#334155' : '#CBD5E1',
    primary: '#2563EB',
    success: '#047857',
  };

  const load = useCallback(async () => {
    if (!groupId) {
      setError('No group was selected.');
      setLoading(false);
      return;
    }
    try {
      setError('');
      const response = await getGroupAttendanceSessions(groupId);
      // Tolerate both the current {canManage, sessions} shape and a bare array.
      const data = response?.data;
      const list = Array.isArray(data) ? data : data?.sessions || [];
      setRows(Array.isArray(list) ? list : []);
      setCanManage(Boolean(data?.canManage) || Boolean(list?.[0]?.session?.canManage));
    } catch (failure) {
      setError(failure.message || 'Attendance sessions could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // Group percentage strip is informational — never block the list on it.
    try {
      const summaryResponse = await getGroupAttendanceSummary(groupId);
      if (summaryResponse?.data) setSummary(summaryResponse.data);
    } catch {
      // silent
    }
  }, [groupId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const openSession = (session) => {
    navigation.navigate('AttendanceSessionDetails', {
      sessionId: session.id,
      groupId,
      groupName,
    });
  };

  const renderSession = ({ item }) => {
    const session = item.session || item;
    const meta = statusMeta(item.myStatus || session.status);
    const isActive = session.status === 'Active';
    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => openSession(session)}
        style={[
          styles.sessionCard,
          { backgroundColor: colors.card, borderColor: isActive ? colors.success : colors.border },
        ]}
      >
        <View style={styles.sessionTop}>
          <Text style={[styles.sessionTitle, { color: colors.text }]} numberOfLines={1}>
            {session.title}
          </Text>
          <View style={[styles.pill, { backgroundColor: meta.bg }]}>
            <Text style={[styles.pillText, { color: meta.fg }]}>
              {item.myStatus || session.status}
            </Text>
          </View>
        </View>
        <Text style={[styles.sessionLine, { color: colors.muted }]} numberOfLines={1}>
          {session.locationName} · within {session.radiusMeters} m
        </Text>
        <Text style={[styles.sessionLine, { color: colors.muted }]}>
          {formatAttendanceDate(session.attendanceDate)} · {formatWallTime(session.startTime)} –{' '}
          {formatWallTime(session.endTime)}
        </Text>
        <View style={styles.sessionFooter}>
          <Text style={[styles.sessionLine, { color: colors.muted }]}>
            {item.presentCount ?? 0}/{item.totalMembers ?? 0} present
            {item.lateCount ? ` · ${item.lateCount} late` : ''}
            {item.absentCount ? ` · ${item.absentCount} absent` : ''}
          </Text>
          {isActive && (
            <View style={[styles.checkInChip, { backgroundColor: colors.primary }]}>
              <Text style={styles.checkInChipText}>CHECK IN</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityLabel="Go back"
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTitles}>
          <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
            Group Attendance
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.muted }]} numberOfLines={1}>
            {groupName}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityLabel="Attendance history"
          onPress={() => navigation.navigate('AttendanceHistory', { groupId, groupName })}
          style={styles.headerButton}
        >
          <Icon name="time-outline" size={23} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {!!summary && summary.eligibleSessions > 0 && (
        <View style={[styles.summaryStrip, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Icon name="clipboard-outline" size={20} color={colors.primary} />
          <Text style={[styles.summaryText, { color: colors.text }]}>
            Overall attendance {summary.overallAttendancePercentage ?? 0}% ·{' '}
            {summary.eligibleSessions} session{summary.eligibleSessions === 1 ? '' : 's'}
          </Text>
        </View>
      )}

      {canManage && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() =>
            navigation.navigate('CreateAttendanceSession', { groupId, groupName })
          }
          style={[styles.createButton, { backgroundColor: colors.primary }]}
        >
          <Icon name="calendar-outline" size={20} color="#FFFFFF" />
          <Text style={styles.createButtonText}>NEW ATTENDANCE SESSION</Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.centerText, { color: colors.muted }]}>Loading attendance sessions…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Icon name="alert-circle-outline" size={40} color="#DC2626" />
          <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
          <TouchableOpacity
            onPress={() => {
              setLoading(true);
              load();
            }}
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.retryText}>RETRY</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={item => String((item.session || item).id)}
          renderItem={renderSession}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Icon name="calendar-clear-outline" size={44} color={colors.muted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No attendance sessions yet</Text>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                {canManage
                  ? 'Create the first session — pick the location on the map, set the time window and radius, and members will be able to check in with GPS.'
                  : 'Your group administrator has not scheduled an attendance session yet.'}
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  headerButton: { width: 40, height: 40, alignItems: 'flex-end', justifyContent: 'center' },
  headerTitles: { flex: 1 },
  headerTitle: { fontSize: 19, fontWeight: '800' },
  headerSubtitle: { fontSize: 13, marginTop: 1 },
  summaryStrip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 10,
    paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderRadius: 12,
  },
  summaryText: { fontSize: 13, fontWeight: '700' },
  createButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginHorizontal: 16, marginBottom: 12, minHeight: 48, borderRadius: 13,
  },
  createButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.4 },
  listContent: { paddingHorizontal: 16, paddingBottom: 24, gap: 12, flexGrow: 1 },
  sessionCard: { borderWidth: 1.5, borderRadius: 16, padding: 14 },
  sessionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sessionTitle: { flex: 1, fontSize: 16, fontWeight: '800' },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: '800' },
  sessionLine: { fontSize: 13, marginTop: 5 },
  sessionFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 9 },
  checkInChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  checkInChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  centerText: { fontSize: 14 },
  errorText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  retryButton: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, marginTop: 6 },
  retryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  emptyTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyText: { fontSize: 13.5, textAlign: 'center', lineHeight: 19 },
});

export default GroupAttendanceScreen;
