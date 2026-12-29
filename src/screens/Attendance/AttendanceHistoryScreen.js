import { pktNowWall } from '../../utils/appTime';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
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
import { apiClient } from '../../utils/apiClient';
import { dateOnlyString } from '../../utils/taskDates';
import {
  getAttendanceHistory,
  formatAttendanceDate,
  formatClockTime,
  formatDurationMinutes,
  statusMeta,
} from '../../services/attendance';

/**
 * Attendance History — filterable record list across sessions.
 * Filters: group (chips from /User/groups), status, date range, and a
 * student-name search applied client-side over the fetched rows.
 * The API enforces scope: students only ever receive their own
 * records; group administrators may scope to a group/member.
 * History rows are never deleted when new sessions are created.
 */
const STATUS_FILTERS = [
  { key: '', label: 'All' },
  { key: 'Present', label: 'Present' },
  { key: 'Late', label: 'Late' },
  { key: 'Left Early', label: 'Left Early' },
  { key: 'Absent', label: 'Absent' },
  { key: 'Incomplete', label: 'Incomplete' },
];

const AttendanceHistoryScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const initialGroupId = route?.params?.groupId ?? null;

  const colors = {
    bg: theme.bg || (isDark ? '#1E1E1E' : '#B7C9DB'),
    card: theme.card || (isDark ? '#2C2C2C' : '#EDEDED'),
    text: theme.text || (isDark ? '#FFFFFF' : '#000000'),
    muted: isDark ? '#94A3B8' : '#475569',
    border: isDark ? '#334155' : '#CBD5E1',
    primary: '#2563EB',
    danger: '#DC2626',
    inputBg: isDark ? '#111827' : '#FFFFFF',
  };

  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState(initialGroupId);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(null);
  const [dateTo, setDateTo] = useState(null);
  const [picker, setPicker] = useState(null);

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadGroups = useCallback(async () => {
    try {
      const response = await apiClient('/User/groups');
      const list = Array.isArray(response?.data) ? response.data : [];
      setGroups(list.map(g => ({ id: g.id ?? g.groupId, name: g.name || 'Group' })));
    } catch {
      setGroups([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setError('');
      const response = await getAttendanceHistory({
        groupId,
        status: status || undefined,
        dateFrom: dateFrom ? dateOnlyString(dateFrom) : undefined,
        dateTo: dateTo ? dateOnlyString(dateTo) : undefined,
      });
      setRows(Array.isArray(response?.data) ? response.data : []);
    } catch (failure) {
      setError(failure.message || 'Attendance history could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [groupId, status, dateFrom, dateTo]);

  useFocusEffect(
    useCallback(() => {
      loadGroups();
      load();
    }, [load, loadGroups]),
  );

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(row =>
      String(row.record?.memberName || '').toLowerCase().includes(query),
    );
  }, [rows, search]);

  const onPickerChange = (which) => (event, value) => {
    if (Platform.OS !== 'ios') setPicker(null);
    if (!value) return;
    if (which === 'from') setDateFrom(value);
    else setDateTo(value);
  };

  const clearFilters = () => {
    setGroupId(initialGroupId);
    setStatus('');
    setSearch('');
    setDateFrom(null);
    setDateTo(null);
  };

  const renderRow = ({ item }) => {
    const record = item.record || {};
    const session = item.session || {};
    const meta = statusMeta(record.attendanceStatus);
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() =>
          navigation.navigate('AttendanceSessionDetails', {
            sessionId: session.id,
            groupId: session.groupId,
            groupName: session.groupName,
          })
        }
        style={[styles.rowCard, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <View style={styles.rowTop}>
          <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
            {session.title || 'Attendance session'}
          </Text>
          <View style={[styles.pill, { backgroundColor: meta.bg }]}>
            <Text style={[styles.pillText, { color: meta.fg }]}>{record.attendanceStatus}</Text>
          </View>
        </View>
        <Text style={[styles.rowLine, { color: colors.muted }]} numberOfLines={1}>
          {record.memberName}
          {session.groupName ? ` · ${session.groupName}` : ''}
        </Text>
        <Text style={[styles.rowLine, { color: colors.muted }]} numberOfLines={1}>
          {formatAttendanceDate(session.attendanceDate)} · {session.locationName}
        </Text>
        <Text style={[styles.rowLine, { color: colors.text }]}>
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
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Attendance History</Text>
        <TouchableOpacity accessibilityLabel="Clear filters" onPress={clearFilters} style={styles.backButton}>
          <Icon name="filter-outline" size={23} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <View style={styles.filters}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search student name…"
          placeholderTextColor={colors.muted}
          style={[styles.searchInput, { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text }]}
        />

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={[{ id: null, name: 'All Groups' }, ...groups]}
          keyExtractor={(item, index) => String(item.id ?? `all-${index}`)}
          contentContainerStyle={styles.chipList}
          renderItem={({ item }) => {
            const selected = String(groupId ?? '') === String(item.id ?? '');
            return (
              <TouchableOpacity
                onPress={() => setGroupId(item.id)}
                style={[
                  styles.chip,
                  { borderColor: colors.border, backgroundColor: colors.card },
                  selected && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
              >
                <Text style={[styles.chipText, { color: selected ? '#FFFFFF' : colors.text }]}>
                  {item.name}
                </Text>
              </TouchableOpacity>
            );
          }}
        />

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={STATUS_FILTERS}
          keyExtractor={item => item.key || 'all-status'}
          contentContainerStyle={styles.chipList}
          renderItem={({ item }) => {
            const selected = status === item.key;
            return (
              <TouchableOpacity
                onPress={() => setStatus(item.key)}
                style={[
                  styles.chip,
                  { borderColor: colors.border, backgroundColor: colors.card },
                  selected && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
              >
                <Text style={[styles.chipText, { color: selected ? '#FFFFFF' : colors.text }]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />

        <View style={styles.dateRow}>
          <TouchableOpacity
            onPress={() => setPicker('from')}
            style={[styles.dateField, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Icon name="calendar-outline" size={16} color={colors.primary} />
            <Text style={[styles.dateText, { color: colors.text }]}>
              From {dateFrom ? formatAttendanceDate(dateOnlyString(dateFrom)) : 'any'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setPicker('to')}
            style={[styles.dateField, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Icon name="calendar-outline" size={16} color={colors.primary} />
            <Text style={[styles.dateText, { color: colors.text }]}>
              To {dateTo ? formatAttendanceDate(dateOnlyString(dateTo)) : 'any'}
            </Text>
          </TouchableOpacity>
        </View>

        {picker && (
          <View style={styles.pickerWrap}>
            <DateTimePicker
              value={(picker === 'from' ? dateFrom : dateTo) || pktNowWall()}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={onPickerChange(picker)}
            />
            {Platform.OS === 'ios' && (
              <TouchableOpacity onPress={() => setPicker(null)} style={[styles.doneButton, { backgroundColor: colors.primary }]}>
                <Text style={styles.doneButtonText}>DONE</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.muted, marginTop: 10 }}>Loading attendance history…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Icon name="alert-circle-outline" size={40} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
          <TouchableOpacity onPress={() => { setLoading(true); load(); }} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={styles.retryText}>RETRY</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={visibleRows}
          keyExtractor={item => String(item.record?.id)}
          renderItem={renderRow}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Icon name="time-outline" size={44} color={colors.muted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No attendance records found</Text>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                Try a different group, status or date range. Completed sessions stay here permanently.
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
};

const MiniBadge = ({ text, fg, bg }) => (
  <View style={[styles.miniBadge, { backgroundColor: bg }]}>
    <Text style={[styles.miniBadgeText, { color: fg }]}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '800' },
  filters: { paddingHorizontal: 16, paddingBottom: 6 },
  searchInput: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, fontSize: 14 },
  chipList: { gap: 8, paddingVertical: 8, paddingRight: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7 },
  chipText: { fontSize: 12.5, fontWeight: '800' },
  dateRow: { flexDirection: 'row', gap: 10, marginTop: 2, marginBottom: 8 },
  dateField: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7,
    borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 10,
  },
  dateText: { fontSize: 12.5, fontWeight: '700' },
  pickerWrap: { alignItems: 'center', marginBottom: 6 },
  doneButton: { paddingHorizontal: 20, paddingVertical: 9, borderRadius: 10, marginTop: 6 },
  doneButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  listContent: { paddingHorizontal: 16, paddingBottom: 24, gap: 11, flexGrow: 1 },
  rowCard: { borderWidth: 1, borderRadius: 14, padding: 13 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '800' },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillText: { fontSize: 11.5, fontWeight: '800' },
  rowLine: { fontSize: 12.5, marginTop: 5 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  miniBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  miniBadgeText: { fontSize: 10, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 9 },
  errorText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  retryButton: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  retryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
});

export default AttendanceHistoryScreen;
