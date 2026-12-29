import { formatPktTime } from '../utils/appTime';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../context/ThemeContext';
import {
  fetchAssignmentStatus,
  formatAssignmentDistance,
  restartNearestAssignment,
} from '../services/taskAssignment';

// ============================================================
// TASK ASSIGNMENT STATUS CARD (Feature 8, spec §5/§8)
// ------------------------------------------------------------
// Shown on TaskOverviewScreen for group tasks. Behaviour:
//   - creator / group admin: live process status, the full offer
//     history (who was offered, distance, outcome — simulated
//     coordinates flagged), and RESTART controls. On Exhausted it
//     shows the spec message ("No available group member accepted
//     this task...") with restart (optionally retrying declined
//     members) and a manual-assign hint.
//   - current recipient: a prominent "You have a pending request"
//     call to action that opens the request screen.
//   - everyone else: nothing (offer privacy, spec §4).
// ============================================================
const STATUS_COLORS = {
  Pending: '#0284C7',
  Assigned: '#10B981',
  Exhausted: '#DC2626',
  Cancelled: '#9CA3AF',
};

const RequestStatusBadge = ({ status, isDark }) => {
  const map = {
    Pending: ['#0284C7', isDark ? '#0C2A44' : '#E0F2FE'],
    Accepted: ['#10B981', isDark ? '#052E1C' : '#D1FAE5'],
    Declined: ['#F59E0B', isDark ? '#3F2D10' : '#FEF3C7'],
    TimedOut: ['#DC2626', isDark ? '#450A0A' : '#FEE2E2'],
    Cancelled: ['#9CA3AF', isDark ? '#27272A' : '#F3F4F6'],
  };
  const [color, bg] = map[status] || map.Cancelled;
  return (
    <View style={[styles.requestBadge, { backgroundColor: bg }]}>
      <Text style={[styles.requestBadgeText, { color }]}>{status}</Text>
    </View>
  );
};

const TaskAssignmentStatusCard = ({ taskId }) => {
  const { isDark } = useTheme();
  const theme = useTheme().theme || {};
  const text = theme.text || (isDark ? '#FFFFFF' : '#0F172A');
  const muted = isDark ? '#94A3B8' : '#64748B';
  const surface = theme.card || (isDark ? '#1E293B' : '#FFFFFF');
  const border = isDark ? '#334155' : '#D8E1EA';
  const primary = isDark ? '#38BDF8' : '#0284C7';

  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryDeclined, setRetryDeclined] = useState(false);
  const mounted = useRef(true);
  const id = Number(taskId);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!Number.isSafeInteger(id) || id <= 0) return;
    setLoading(current => status == null || current);
    try {
      const response = await fetchAssignmentStatus(id);
      if (mounted.current && response?.success) setStatus(response.data || null);
    } catch (_) {
      // the task screen stays usable even when this call fails
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // While the process is live, poll so the creator sees progress.
  useEffect(() => {
    if (status?.processStatus !== 'Pending') return undefined;
    const interval = setInterval(load, 15000);
    return () => clearInterval(interval);
  }, [status?.processStatus, load]);

  if (!Number.isSafeInteger(id) || id <= 0) return null;

  // Defined before every early return: the "no process yet" branch also
  // starts a fresh assignment from here.
  const startProcess = async restartCall => {
    if (busy) return;
    setBusy(true);
    try {
      const response = await restartCall(id, {
        responseTimeoutMinutes: status?.responseTimeoutMinutes,
        retryDeclined,
      });
      if (!response?.success) {
        throw new Error(response?.message || 'The assignment could not be started.');
      }
      Alert.alert('Assignment started', response.message || 'The nearest member was offered the task.');
      await load();
    } catch (failure) {
      Alert.alert('Could not start assignment', failure.message || 'Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (loading && !status) {
    return (
      <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
        <ActivityIndicator color={primary} />
      </View>
    );
  }

  // Once a member holds the task, the assignment is settled. Never offer to
  // "assign to nearest" again from this card (reassignment is a manual edit).
  const isAssigned = status?.assignedToUserId != null;

  if (!status || status.processStatus == null) {
    // No assignment has ever been started. Only the task creator may see
    // the "Assign to Nearest Member" button, and only while unassigned.
    if (!status?.isTaskCreator || isAssigned) return null;
    return (
      <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
        <View style={styles.headerRow}>
          <Icon name="navigate-circle-outline" size={18} color={primary} />
          <Text style={[styles.title, { color: text }]}>Nearest-Member Assignment</Text>
        </View>
        <Text style={[styles.helper, { color: muted }]}>
          Offer this task to the nearest available group member first. They accept or decline,
          and the next nearest member is asked automatically.
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={() => startProcess(restartNearestAssignment)}
          style={[styles.primaryButton, { backgroundColor: primary }]}
        >
          {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
          <Text style={styles.primaryButtonText}>Assign to Nearest Member</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const statusColor = STATUS_COLORS[status.processStatus] || '#9CA3AF';

  const exhausted = status.processStatus === 'Exhausted';

  return (
    <View style={[styles.card, { backgroundColor: surface, borderColor: statusColor }]}>
      <View style={styles.headerRow}>
        <Icon name="navigate-circle-outline" size={18} color={statusColor} />
        <Text style={[styles.title, { color: text }]}>Nearest-Member Assignment</Text>
        <View style={[styles.statusPill, { backgroundColor: statusColor }]}>
          <Text style={styles.statusPillText}>{status.processStatus.toUpperCase()}</Text>
        </View>
      </View>

      {status.isCurrentRecipient && status.currentRecipient?.requestStatus === 'Pending' ? (
        <View style={[styles.recipientBanner, { borderColor: primary }]}>
          <Text style={[styles.helper, { color: text }]}>
            This task is currently offered to YOU ({formatAssignmentDistance(status.currentRecipient.distanceInMeters)} away).
          </Text>
        </View>
      ) : null}

      {status.canManage ? (
        <>
          {isAssigned ? (
            <View style={[styles.assignedBox, { borderColor: '#10B981' }]}>
              <Icon name="checkmark-circle-outline" size={18} color="#10B981" />
              <Text style={[styles.assignedText, { color: text }]}>
                Assigned to {status.assignedToName || 'a group member'}.
              </Text>
            </View>
          ) : null}

          {status.currentRecipient ? (
            <View style={styles.currentRow}>
              <Icon name="person-circle-outline" size={20} color={primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.currentName, { color: text }]}>
                  {status.currentRecipient.name}
                  {status.currentRecipient.isSimulatedLocation ? '  (SIM)' : ''}
                </Text>
                <Text style={[styles.currentMeta, { color: muted }]}>
                  {formatAssignmentDistance(status.currentRecipient.distanceInMeters)} · deadline{' '}
                  {formatPktTime(status.currentRecipient.responseDeadline)}
                </Text>
              </View>
              <RequestStatusBadge status={status.currentRecipient.requestStatus} isDark={isDark} />
            </View>
          ) : (
            <Text style={[styles.helper, { color: muted }]}>
              {status.cancelReason || 'No offer is currently out.'}
            </Text>
          )}

          {Array.isArray(status.offers) && status.offers.length > 0 ? (
            <View style={styles.history}>
              {status.offers.map(offer => (
                <View key={offer.requestId} style={styles.historyRow}>
                  <Text style={[styles.historyIndex, { color: muted }]}>#{offer.sequenceNumber}</Text>
                  <Text style={[styles.historyName, { color: text }]} numberOfLines={1}>
                    {offer.name}
                    {offer.isSimulatedLocation ? '  (SIM)' : ''}
                  </Text>
                  <Text style={[styles.historyDistance, { color: muted }]}>
                    {formatAssignmentDistance(offer.distanceInMeters)}
                  </Text>
                  <RequestStatusBadge status={offer.requestStatus} isDark={isDark} />
                </View>
              ))}
            </View>
          ) : null}

          {exhausted ? (
            <View style={[styles.exhaustedBox, { borderColor: '#DC2626' }]}>
              <Icon name="warning-outline" size={18} color="#DC2626" />
              <Text style={[styles.exhaustedText, { color: '#DC2626' }]}>
                No available group member accepted this task. You can manually assign it or
                restart the nearest-member assignment process.
              </Text>
            </View>
          ) : null}

          {status.processStatus !== 'Pending' && !isAssigned ? (
            <View style={styles.restartBlock}>
              <View style={styles.retryRow}>
                <Text style={[styles.retryLabel, { color: muted }]}>Retry declined members</Text>
                <Switch value={retryDeclined} onValueChange={setRetryDeclined} />
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={busy}
                onPress={() => startProcess(restartNearestAssignment)}
                style={[styles.primaryButton, { backgroundColor: primary }, busy && styles.disabled]}
              >
                {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
                <Text style={styles.primaryButtonText}>Restart Assignment</Text>
              </TouchableOpacity>
              <Text style={[styles.helper, { color: muted }]}>
                Manual assignment still works from the existing task edit screen.
              </Text>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 16, borderWidth: 1, marginHorizontal: 16, marginTop: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '800' },
  statusPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusPillText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  currentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  currentName: { fontSize: 14, fontWeight: '700' },
  currentMeta: { fontSize: 12, marginTop: 2 },
  requestBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  requestBadgeText: { fontSize: 10, fontWeight: '800' },
  history: { borderTopWidth: 1, borderTopColor: 'rgba(148,163,184,0.3)', marginTop: 8, paddingTop: 8, gap: 6 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyIndex: { width: 22, fontSize: 12, fontWeight: '700' },
  historyName: { flex: 1, fontSize: 13, fontWeight: '600' },
  historyDistance: { fontSize: 12 },
  helper: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  exhaustedBox: {
    flexDirection: 'row',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    alignItems: 'flex-start',
  },
  exhaustedText: { flex: 1, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  assignedBox: {
    flexDirection: 'row',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    alignItems: 'center',
  },
  assignedText: { flex: 1, fontSize: 13, fontWeight: '700' },
  restartBlock: { marginTop: 12, gap: 8 },
  retryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  retryLabel: { fontSize: 13 },
  primaryButton: {
    minHeight: 46,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  recipientBanner: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  disabled: { opacity: 0.6 },
});

export default TaskAssignmentStatusCard;
