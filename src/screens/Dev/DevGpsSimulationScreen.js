import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../../context/ThemeContext';
import { apiClient } from '../../utils/apiClient';
import { haversineMeters, formatDistance } from '../../services/location';
import { takePickedLocation, setPickerDraft } from '../../services/locationPicker';
import {
  formatAssignmentDistance,
  restartNearestAssignment,
} from '../../services/taskAssignment';
import TaskAssignmentStatusCard from '../../components/TaskAssignmentStatusCard';

// ============================================================
// DEVELOPMENT GPS SIMULATION PANEL (Feature 8 testing aid)
// ------------------------------------------------------------
// DEV/DEMO ONLY — reachable from Settings only while the backend
// reports GpsSimulation enabled AND this account is authorized.
// It exists because the FYP developer rarely has four physical
// phones: from here they
//   1. pick a test group and PIN coordinates per member
//      (PUT /GpsSimulation/override — stored in DevLocationOverrides,
//      real GPS is never overwritten, rows are flagged SIM),
//   2. pick a destination (typed or from the existing map picker),
//   3. SEE the Haversine distances sorted nearest-first (display
//      only — the real ordering is recomputed server-side),
//   4. choose one of the group's unassigned location tasks and start
//      the REAL sequential assignment, then watch the live status.
//
// The panel does NOT fake any assignment logic — it only plants
// locations; everything else runs through the production endpoints.
// ============================================================

const asNumber = value => {
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) ? parsed : null;
};

const DevGpsSimulationScreen = ({ navigation }) => {
  const { isDark } = useTheme();
  const theme = useTheme().theme || {};
  const text = theme.text || (isDark ? '#FFFFFF' : '#0F172A');
  const muted = isDark ? '#94A3B8' : '#64748B';
  const surface = theme.card || (isDark ? '#1E293B' : '#FFFFFF');
  const background = theme.bg || (isDark ? '#0F172A' : '#EFF6FF');
  const input = theme.headerBox || (isDark ? '#0B1220' : '#FFFFFF');
  const border = isDark ? '#334155' : '#D8E1EA';
  const primary = isDark ? '#38BDF8' : '#0284C7';

  const [gate, setGate] = useState(null); // { canUse, userId } | 'denied'
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState(null);
  const [members, setMembers] = useState([]);
  const [draftCoords, setDraftCoords] = useState({}); // userId -> {latitude, longitude}
  const [savingId, setSavingId] = useState(null);
  const [destination, setDestination] = useState({ latitude: '', longitude: '' });
  const [tasks, setTasks] = useState([]);
  const [taskId, setTaskId] = useState(null);
  const [timeoutMinutes, setTimeoutMinutes] = useState('2');
  const [autoStart, setAutoStart] = useState('500');
  const [autoStep, setAutoStep] = useState('1000');
  const [busy, setBusy] = useState(false);
  const [statusTick, setStatusTick] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Consume a place picked on the existing LocationPickerScreen.
      const picked = takePickedLocation();
      if (picked?.latitude != null && picked?.longitude != null) {
        setDestination({
          latitude: String(Number(picked.latitude).toFixed(6)),
          longitude: String(Number(picked.longitude).toFixed(6)),
        });
      }
    }, []),
  );

  // Gate + groups
  useEffect(() => {
    (async () => {
      try {
        const status = await apiClient('/GpsSimulation/status');
        if (!mounted.current) return;
        if (!status?.success || !status?.data?.canUse) {
          setGate('denied');
          return;
        }
        setGate(status.data);
        const response = await apiClient('/Task/groups');
        const rows = Array.isArray(response) ? response : response?.data || [];
        const list = rows
          .map(row => ({
            groupId: Number(row.groupId ?? row.GroupId ?? row.id),
            name: row.name ?? row.Name ?? `Group ${row.groupId}`,
          }))
          .filter(row => Number.isSafeInteger(row.groupId) && row.groupId > 0);
        setGroups(list);
        if (list.length) setGroupId(list[0].groupId);
      } catch (failure) {
        if (mounted.current) setGate('denied');
      }
    })();
  }, []);

  // Members + their real/simulated locations
  const loadMembers = useCallback(async () => {
    if (!groupId) return;
    try {
      const response = await apiClient(`/GpsSimulation/overrides/${groupId}`);
      const rows = Array.isArray(response?.data) ? response.data : [];
      if (!mounted.current) return;
      setMembers(rows);
      setDraftCoords(current => {
        const next = { ...current };
        rows.forEach(row => {
          const source = row.simulatedLocation || row.realLocation;
          if (source && next[row.userId] == null) {
            next[row.userId] = {
              latitude: String(Number(source.latitude).toFixed(6)),
              longitude: String(Number(source.longitude).toFixed(6)),
            };
          }
        });
        return next;
      });
      // Unassigned group location tasks that can be assigned right now.
      const tasksResponse = await apiClient(`/Task/group/${encodeURIComponent(groupId)}`);
      const taskRows = Array.isArray(tasksResponse?.data) ? tasksResponse.data
        : Array.isArray(tasksResponse) ? tasksResponse : [];
      const eligible = taskRows
        .map(normaliseTask)
        .filter(task => task && task.groupId && !task.assignedTo &&
                        task.latitude != null && task.longitude != null &&
                        !task.isGroupArrival && !['Done', 'Completed', 'Cancelled', 'Expired', 'Ignored'].includes(task.status));
      setTasks(eligible);
      if (eligible.length) setTaskId(eligible[0].id);
    } catch (_) {
      if (mounted.current) setMembers([]);
    }
  }, [groupId]);

  useFocusEffect(
    useCallback(() => {
      loadMembers();
      const interval = setInterval(loadMembers, 10000);
      return () => clearInterval(interval);
    }, [loadMembers]),
  );

  const saveOverride = async member => {
    const draft = draftCoords[member.userId];
    const lat = asNumber(draft?.latitude);
    const lng = asNumber(draft?.longitude);
    if (lat == null || lng == null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      Alert.alert('Invalid coordinates', 'Latitude must be -90..90 and longitude -180..180.');
      return;
    }
    setSavingId(member.userId);
    try {
      await apiClient('/GpsSimulation/override', {
        method: 'PUT',
        body: JSON.stringify({ userId: member.userId, latitude: lat, longitude: lng }),
      });
      await loadMembers();
      setStatusTick(tick => tick + 1);
    } catch (failure) {
      Alert.alert('Could not save', failure.message || 'Please try again.');
    } finally {
      if (mounted.current) setSavingId(null);
    }
  };

  const clearOverride = async member => {
    setSavingId(member.userId);
    try {
      await apiClient(`/GpsSimulation/override/${member.userId}`, { method: 'DELETE' });
      await loadMembers();
      setStatusTick(tick => tick + 1);
    } catch (failure) {
      Alert.alert('Could not clear', failure.message || 'Please try again.');
    } finally {
      if (mounted.current) setSavingId(null);
    }
  };

  // ONE-TAP auto-fill: members with fresh REAL GPS keep it untouched;
  // everyone else is placed on a ring around the destination by the
  // backend (POST /GpsSimulation/auto-fill). Test data only.
  const autoFill = async () => {
    const centerLat = asNumber(destination.latitude);
    const centerLng = asNumber(destination.longitude);
    if (centerLat == null || centerLng == null) {
      Alert.alert(
        'Set the destination first',
        'Auto-fill spreads the members around the destination — enter it in step 3 (or pick it on the map), then tap Auto-fill again.',
      );
      return;
    }
    if (!groupId || busy) return;
    setBusy(true);
    try {
      const response = await apiClient('/GpsSimulation/auto-fill', {
        method: 'POST',
        body: JSON.stringify({
          groupId,
          centerLatitude: centerLat,
          centerLongitude: centerLng,
          startMeters: asNumber(autoStart) || 500,
          stepMeters: asNumber(autoStep) || 1000,
          overwriteExisting: false,
        }),
      });
      await loadMembers();
      setStatusTick(tick => tick + 1);
      Alert.alert(
        response?.success ? 'Auto-filled (test data)' : 'Nothing changed',
        response?.message || 'Members updated.',
      );
    } catch (failure) {
      Alert.alert('Could not auto-fill', failure.message || 'Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  // Distances are DISPLAY ONLY (rank preview). The real offer order is
  // recomputed by the backend from the same coordinates.
  const ranked = useMemo(() => {
    const lat = asNumber(destination.latitude);
    const lng = asNumber(destination.longitude);
    if (lat == null || lng == null) return [];
    return members
      .map(member => {
        const source = member.simulatedLocation || member.realLocation;
        const lat2 = source ? Number(source.latitude) : null;
        const lng2 = source ? Number(source.longitude) : null;
        return {
          ...member,
          distance:
            lat2 != null && lng2 != null ? haversineMeters(lat, lng, lat2, lng2) : null,
          isSim: Boolean(member.simulatedLocation),
        };
      })
      .filter(member => member.distance != null)
      .sort((a, b) => a.distance - b.distance);
  }, [destination, members]);

  const startAssignment = async () => {
    if (!taskId || busy) return;
    setBusy(true);
    try {
      const response = await restartNearestAssignment(taskId, {
        responseTimeoutMinutes: asNumber(timeoutMinutes) || undefined,
      });
      Alert.alert(
        response?.success ? 'Assignment started (real workflow)' : 'Not started',
        response?.message || 'No offer was sent.',
      );
      setStatusTick(tick => tick + 1);
    } catch (failure) {
      Alert.alert('Could not start', failure.message || 'Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const field = (value, onChange, placeholder, keyboardType = 'default') => (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={muted}
      keyboardType={keyboardType}
      style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]}
    />
  );

  if (gate === 'denied') {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: background }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={background} />
        <View style={styles.center}>
          <Icon name="lock-closed-outline" size={44} color={muted} />
          <Text style={[styles.emptyTitle, { color: text }]}>Simulation unavailable</Text>
          <Text style={[styles.helper, { color: muted }]}>
            GPS simulation is disabled (production) or this account is not an authorized
            development/testing account. Enable GpsSimulation in appsettings.Development.json only.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={background} />
      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back} accessibilityLabel="Go back">
          <Icon name="arrow-back" size={24} color={text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.heading, { color: text }]}>Developer GPS Simulation</Text>
          <Text style={[styles.subheading, { color: muted }]}>
            DEV ONLY · drives the REAL assignment engine · user {gate?.userId ?? '—'}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            setPickerDraft(destination.latitude ? {
              latitude: Number(destination.latitude),
              longitude: Number(destination.longitude),
            } : null);
            navigation.navigate('LocationPickerScreen');
          }}
          style={[styles.mapButton, { borderColor: border }]}
          accessibilityRole="button"
          accessibilityLabel="Pick destination on map"
        >
          <Icon name="map-outline" size={18} color={primary} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* 1. GROUP */}
        <Text style={[styles.label, { color: text }]}>1 · Test group</Text>
        <View style={styles.chipRow}>
          {groups.map(group => (
            <TouchableOpacity
              key={group.groupId}
              onPress={() => {
                setGroupId(group.groupId);
                setTaskId(null);
                setTasks([]);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: groupId === group.groupId }}
              style={[styles.chip, { borderColor: groupId === group.groupId ? primary : border, backgroundColor: input }]}
            >
              <Text style={[styles.chipText, { color: groupId === group.groupId ? primary : text }]} numberOfLines={1}>
                {group.name}
              </Text>
            </TouchableOpacity>
          ))}
          {!groups.length ? <Text style={[styles.helper, { color: muted }]}>No groups available for this account.</Text> : null}
        </View>

        {/* 2. MEMBERS */}
        <Text style={[styles.label, { color: text }]}>2 · Pin member coordinates (test data)</Text>
        {members.map(member => {
          const draft = draftCoords[member.userId] || { latitude: '', longitude: '' };
          return (
            <View key={member.userId} style={[styles.memberCard, { backgroundColor: surface, borderColor: border }]}>
              <View style={styles.memberHeader}>
                <Text style={[styles.memberName, { color: text }]} numberOfLines={1}>
                  {member.name}
                  {member.role === 'Admin' ? '  (admin)' : ''}
                </Text>
                {member.simulatedLocation ? (
                  <View style={styles.simBadge}>
                    <Text style={styles.simBadgeText}>SIM</Text>
                  </View>
                ) : member.realLocation ? (
                  <Text style={[styles.realNote, { color: muted }]}>real GPS</Text>
                ) : (
                  <Text style={[styles.realNote, { color: muted }]}>no location</Text>
                )}
              </View>
              <View style={styles.coordRow}>
                {field(draft.latitude, value => setDraftCoords(current => ({
                  ...current, [member.userId]: { ...draft, latitude: value },
                })), 'latitude', 'numeric')}
                {field(draft.longitude, value => setDraftCoords(current => ({
                  ...current, [member.userId]: { ...draft, longitude: value },
                })), 'longitude', 'numeric')}
                <TouchableOpacity
                  onPress={() => saveOverride(member)}
                  disabled={savingId === member.userId}
                  style={[styles.smallButton, { backgroundColor: primary }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Save simulated location for ${member.name}`}
                >
                  {savingId === member.userId
                    ? <ActivityIndicator color="#FFFFFF" size="small" />
                    : <Text style={styles.smallButtonText}>Set</Text>}
                </TouchableOpacity>
                {member.simulatedLocation ? (
                  <TouchableOpacity
                    onPress={() => clearOverride(member)}
                    style={[styles.smallButton, styles.clearButton, { borderColor: border }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Clear simulated location for ${member.name}`}
                  >
                    <Text style={[styles.smallButtonText, { color: '#DC2626' }]}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        })}

        {/* 2b. ONE-TAP AUTO-FILL */}
        <View style={[styles.memberCard, { backgroundColor: surface, borderColor: border }]}>
          <View style={styles.memberHeader}>
            <Icon name="flash-outline" size={16} color={primary} />
            <Text style={[styles.memberName, { color: text }]}>Auto-fill test locations (one tap)</Text>
          </View>
          <Text style={[styles.helper, { color: muted }]}>
            Members with a FRESH real GPS keep it untouched — everyone else is automatically
            placed around the destination (step 3): first at start distance, +step per member.
            Simulated only; real GPS is never overwritten.
          </Text>
          <View style={styles.coordRow}>
            {field(autoStart, setAutoStart, 'start (m)', 'numeric')}
            {field(autoStep, setAutoStep, 'step (m)', 'numeric')}
            <TouchableOpacity
              onPress={autoFill}
              disabled={busy || !groupId}
              style={[styles.smallButton, { backgroundColor: '#F59E0B' }, busy && styles.disabled]}
              accessibilityRole="button"
              accessibilityLabel="Auto-fill simulated locations for members without fresh GPS"
            >
              {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.smallButtonText}>AUTO-FILL</Text>}
            </TouchableOpacity>
          </View>
        </View>

        {/* 3. DESTINATION */}
        <Text style={[styles.label, { color: text }]}>3 · Task destination</Text>
        <View style={[styles.memberCard, { backgroundColor: surface, borderColor: border }]}>
          <View style={styles.coordRow}>
            {field(destination.latitude, value => setDestination(current => ({ ...current, latitude: value })), 'destination latitude', 'numeric')}
            {field(destination.longitude, value => setDestination(current => ({ ...current, longitude: value })), 'destination longitude', 'numeric')}
          </View>
          <Text style={[styles.helper, { color: muted }]}>
            Type coordinates or tap the map icon (top-right) to pick the destination.
          </Text>
        </View>

        {/* 4. DISTANCE PREVIEW */}
        <Text style={[styles.label, { color: text }]}>4 · Distance preview (Haversine, nearest first)</Text>
        <View style={[styles.memberCard, { backgroundColor: surface, borderColor: border }]}>
          {ranked.length === 0 ? (
            <Text style={[styles.helper, { color: muted }]}>
              Set a destination and member coordinates to preview the offer order.
            </Text>
          ) : (
            ranked.map((member, index) => (
              <View key={member.userId} style={styles.rankRow}>
                <Text style={[styles.rankIndex, { color: primary }]}>{index + 1}</Text>
                <Text style={[styles.rankName, { color: text }]} numberOfLines={1}>{member.name}</Text>
                {member.isSim ? <Text style={styles.simInline}>SIM</Text> : null}
                <Text style={[styles.rankDistance, { color: muted }]}>{formatAssignmentDistance(member.distance)}</Text>
              </View>
            ))
          )}
          <Text style={[styles.helper, { color: muted }]}>
            Preview only — the backend recomputes distances and freshness when the assignment starts.
          </Text>
        </View>

        {/* 5. START */}
        <Text style={[styles.label, { color: text }]}>5 · Run the REAL assignment</Text>
        <View style={[styles.memberCard, { backgroundColor: surface, borderColor: border }]}>
          {tasks.length === 0 ? (
            <Text style={[styles.helper, { color: muted }]}>
              No unassigned location-based group task available. Create one first
              (task creation → group → location mode → Assign to Nearest Member).
            </Text>
          ) : (
            <>
              <Text style={[styles.label, { color: text }]}>Task</Text>
              {tasks.map(task => (
                <TouchableOpacity
                  key={task.id}
                  onPress={() => setTaskId(task.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: taskId === task.id }}
                  style={[styles.taskChoice, { borderColor: taskId === task.id ? primary : border }]}
                >
                  <Icon name={taskId === task.id ? 'radio-button-on' : 'radio-button-off'} size={18} color={primary} />
                  <Text style={[styles.taskChoiceText, { color: text }]} numberOfLines={1}>{task.title}</Text>
                </TouchableOpacity>
              ))}
              <Text style={[styles.label, { color: text }]}>Response window (minutes)</Text>
              {field(timeoutMinutes, setTimeoutMinutes, '2', 'numeric')}
              <TouchableOpacity
                onPress={startAssignment}
                disabled={busy || !taskId}
                style={[styles.primaryButton, { backgroundColor: primary }, (!taskId || busy) && styles.disabled]}
                accessibilityRole="button"
                accessibilityLabel="Start nearest-member assignment"
              >
                {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
                <Text style={styles.primaryButtonText}>START REAL ASSIGNMENT</Text>
              </TouchableOpacity>
              <Text style={[styles.helper, { color: muted }]}>
                Test scenarios: accept/decline as the offered member (banner or request screen),
                or set the window to 1 minute and stay offline to test the timeout sweep.
              </Text>
            </>
          )}
        </View>

        {/* LIVE STATUS — the same card admins see on the task screen */}
        {taskId ? (
          <>
            <Text style={[styles.label, { color: text }]}>6 · Live assignment status</Text>
            <TaskAssignmentStatusCard key={`${taskId}:${statusTick}`} taskId={taskId} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const normaliseTask = row => {
  const id = Number(row?.id ?? row?.Id);
  if (!Number.isSafeInteger(id)) return null;
  return {
    id,
    title: row.title ?? row.Title ?? 'Task',
    groupId: row.groupId ?? row.GroupId,
    assignedTo: row.assignedTo ?? row.AssignedTo ?? null,
    latitude: row.latitude ?? row.Latitude ?? null,
    longitude: row.longitude ?? row.Longitude ?? null,
    isGroupArrival: row.isGroupArrival === true,
    status: String(row.status ?? row.Status ?? 'Pending'),
  };
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
  },
  back: { paddingVertical: 6, paddingRight: 4 },
  heading: { fontSize: 19, fontWeight: '800' },
  subheading: { fontSize: 11, marginTop: 2 },
  mapButton: { borderWidth: 1, borderRadius: 10, padding: 8 },
  content: { padding: 16, paddingBottom: 40, gap: 6 },
  label: { fontSize: 14, fontWeight: '700', marginTop: 12, marginBottom: 8 },
  helper: { fontSize: 12, lineHeight: 18, marginTop: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, maxWidth: '100%' },
  chipText: { fontSize: 13, fontWeight: '600' },
  memberCard: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 8 },
  memberHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  memberName: { flex: 1, fontSize: 14, fontWeight: '700' },
  simBadge: { backgroundColor: '#F59E0B', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  simBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  realNote: { fontSize: 11 },
  coordRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  smallButton: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearButton: { backgroundColor: 'transparent', borderWidth: 1 },
  smallButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  rankIndex: { width: 20, fontSize: 14, fontWeight: '800' },
  rankName: { flex: 1, fontSize: 13, fontWeight: '600' },
  rankDistance: { fontSize: 12 },
  simInline: {
    backgroundColor: '#F59E0B',
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  taskChoice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginBottom: 6,
  },
  taskChoiceText: { flex: 1, fontSize: 13, fontWeight: '600' },
  primaryButton: {
    minHeight: 50,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.3 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});

export default DevGpsSimulationScreen;
