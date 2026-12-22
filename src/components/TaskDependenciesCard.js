import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../context/ThemeContext';
import {
  blockedReasonText,
  getDependencyCandidates,
  getTaskDependencies,
  isTaskBlocked,
  removeTaskDependency,
  replaceTaskDependencies,
} from '../services/taskDependencies';

// ============================================================
// TASK DEPENDENCIES CARD  (Task 4)
// ------------------------------------------------------------
// The one "Task Dependencies" section used by BOTH the
// personal task screen (TaskOverviewScreen) and the group task
// screen (TaskGroupOverviewScreen) — mirroring how
// TaskAttachmentsCard is shared by both. The screens only add:
//
//   <TaskDependenciesCard taskId={task?.id} task={task} groupId={task?.groupId} />
//
// Everything is decided by the API response:
//   * prerequisites with their stored statuses
//   * isBlocked / blockedReason (calculated server-side — the
//     task's own stored status is never overwritten by "Blocked")
//   * dependentTasks ("tasks waiting for this task")
//   * canManageDependencies (owner for personal tasks; creator
//     or live group member for group tasks) — the Manage button
//     and per-row remove only appear when the server allows it,
//     and the server re-checks every mutation anyway.
//
// "Manage dependencies" opens a picker limited to the same
// scope (own personal tasks, or the same group's tasks) and
// saves with PUT (replace). The server validates the complete
// new set — scope, duplicates, cycles — BEFORE replacing
// anything, so a rejected save leaves the current links intact.
// ============================================================

const statusChipFor = (item, colors) => {
  const status = String(item?.status || 'Pending');
  const key = status.toLowerCase();
  if (key === 'done' || item?.isCompleted) {
    return { label: 'Done', color: colors.successText, bg: colors.successBg, icon: 'checkmark-circle' };
  }
  if (key === 'cancelled') {
    return { label: 'Cancelled', color: colors.dangerText, bg: colors.dangerBg, icon: 'close-circle' };
  }
  return { label: status, color: colors.warningText, bg: colors.warningBg, icon: 'time' };
};

const TaskDependenciesCard = ({ taskId, task, groupId }) => {
  const { isDark } = useTheme();
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [manageVisible, setManageVisible] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState('');
  const [saving, setSaving] = useState(false);

  const resolvedGroupId = groupId ?? task?.groupId ?? null;

  const colors = useMemo(
    () => ({
      card: isDark ? '#162032' : '#FFFFFF',
      cardSoft: isDark ? '#1C2A42' : '#F3F7FD',
      text: isDark ? '#F1F5F9' : '#0F172A',
      muted: isDark ? '#94A3B8' : '#64748B',
      border: isDark ? '#26344D' : '#E2E8F0',
      accent: isDark ? '#38BDF8' : '#0284C7',
      warningBg: isDark ? '#451A03' : '#FEF3C7',
      warningText: isDark ? '#FBBF24' : '#92400E',
      successBg: isDark ? '#052E16' : '#DCFCE7',
      successText: isDark ? '#4ADE80' : '#166534',
      dangerBg: isDark ? '#450A0A' : '#FEE2E2',
      dangerText: isDark ? '#F87171' : '#B91C1C',
    }),
    [isDark],
  );

  const load = useCallback(async () => {
    if (!taskId) {
      setLoading(false);
      return;
    }
    try {
      const response = await getTaskDependencies(taskId);
      if (!response?.success || !response?.data) {
        throw new Error(response?.message || 'Task dependencies could not be loaded.');
      }
      setInfo(response.data);
      setError('');
    } catch (failure) {
      setError(failure.message || 'Task dependencies could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  // Refresh on focus (returning from completing a prerequisite
  // elsewhere) and whenever this screen's task state changes
  // (e.g. after MarkDone on this same screen).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  const taskStatus = task?.status;
  const taskBlocked = task?.isBlocked;
  useEffect(() => {
    load();
  }, [load, taskStatus, taskBlocked]);

  if (!taskId) return null;

  const prerequisites = Array.isArray(info?.dependencies) ? info.dependencies : [];
  const dependents = Array.isArray(info?.dependentTasks) ? info.dependentTasks : [];
  const canManage = info?.canManageDependencies === true;

  const removeDependency = dependency => {
    Alert.alert(
      'Remove dependency',
      `This task will no longer wait for "${dependency.title}". Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const response = await removeTaskDependency(dependency.dependencyId);
              if (response?.data) setInfo(response.data);
            } catch (failure) {
              Alert.alert(
                'Could not remove dependency',
                failure.message || 'Please try again.',
              );
            }
          },
        },
      ],
    );
  };

  const toggleSelected = id =>
    setSelectedIds(current =>
      current.includes(id) ? current.filter(value => value !== id) : [...current, id],
    );

  const openManage = async () => {
    setManageVisible(true);
    setCandidatesLoading(true);
    setCandidatesError('');
    setSelectedIds(prerequisites.map(item => Number(item.taskId)));
    try {
      const response = await getDependencyCandidates({
        groupId: resolvedGroupId,
        excludeTaskId: taskId,
      });
      if (!response?.success || !Array.isArray(response?.data)) {
        throw new Error('Eligible tasks could not be loaded.');
      }
      setCandidates(response.data);
    } catch (failure) {
      setCandidatesError(failure.message || 'Eligible tasks could not be loaded.');
    } finally {
      setCandidatesLoading(false);
    }
  };

  const saveManage = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const response = await replaceTaskDependencies(taskId, selectedIds);
      if (response?.data) setInfo(response.data);
      setManageVisible(false);
    } catch (failure) {
      // e.g. a circular dependency: the server rejected the whole
      // set and kept the existing links, so stay in the picker.
      Alert.alert('Could not update dependencies', failure.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const titleById = useMemo(() => {
    const map = {};
    [...candidates, ...prerequisites].forEach(item => {
      map[Number(item.taskId ?? item.id)] = item.title;
    });
    return map;
  }, [candidates, prerequisites]);

  const renderStatusChip = item => {
    const chip = statusChipFor(item, colors);
    return (
      <View style={[styles.statusChip, { backgroundColor: chip.bg }]}>
        <Icon name={chip.icon} size={12} color={chip.color} />
        <Text style={[styles.statusChipText, { color: chip.color }]}>{chip.label}</Text>
      </View>
    );
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Icon name="link-outline" size={17} color={colors.accent} />
        <Text style={[styles.sectionTitle, { color: colors.text }]}>TASK DEPENDENCIES</Text>
        {info?.isBlocked ? (
          <View style={[styles.statusChip, { backgroundColor: colors.warningBg }]}>
            <Icon name="lock-closed" size={12} color={colors.warningText} />
            <Text style={[styles.statusChipText, { color: colors.warningText }]}>BLOCKED</Text>
          </View>
        ) : null}
      </View>

      {loading && !info ? (
        <View style={styles.centerRow}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.mutedText, { color: colors.muted }]}>Loading dependencies…</Text>
        </View>
      ) : error && !info ? (
        <View>
          <Text style={[styles.errorText, { color: colors.dangerText }]}>{error}</Text>
          <TouchableOpacity onPress={load} accessibilityRole="button">
            <Text style={[styles.retryText, { color: colors.accent }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {info?.isBlocked ? (
            <View style={[styles.availabilityBanner, { backgroundColor: colors.warningBg }]}>
              <Icon name="lock-closed" size={16} color={colors.warningText} />
              <Text style={[styles.availabilityText, { color: colors.warningText }]}>
                Blocked — {info.blockedReason || blockedReasonText(info)}
              </Text>
            </View>
          ) : prerequisites.length > 0 ? (
            <View style={[styles.availabilityBanner, { backgroundColor: colors.successBg }]}>
              <Icon name="checkmark-circle" size={16} color={colors.successText} />
              <Text style={[styles.availabilityText, { color: colors.successText }]}>
                Available — all prerequisites are complete.
              </Text>
            </View>
          ) : (
            <Text style={[styles.mutedText, { color: colors.muted }]}>
              No prerequisites. This task can be completed any time.
            </Text>
          )}

          {prerequisites.length > 0 ? (
            <View>
              <Text style={[styles.subHeading, { color: colors.text }]}>
                This task depends on completing first:
              </Text>
              {prerequisites.map((item, index) => (
                <View key={`${item.dependencyId}-${item.taskId}`} style={styles.row}>
                  <Text style={[styles.rowIndex, { color: colors.muted }]}>{index + 1}.</Text>
                  <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
                    {item.title}
                  </Text>
                  {renderStatusChip(item)}
                  {canManage ? (
                    <TouchableOpacity
                      onPress={() => removeDependency(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove dependency on ${item.title}`}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Icon name="close-circle" size={20} color={colors.dangerText} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {dependents.length > 0 ? (
            <View>
              <Text style={[styles.subHeading, { color: colors.text }]}>
                Tasks waiting for this task:
              </Text>
              {dependents.map(item => (
                <View key={`dependent-${item.taskId}`} style={styles.row}>
                  <Icon name="hourglass-outline" size={15} color={colors.muted} />
                  <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={[styles.dependentStatus, { color: colors.muted }]}>
                    {item.status}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {canManage ? (
            <TouchableOpacity
              onPress={openManage}
              accessibilityRole="button"
              style={[styles.manageButton, { borderColor: colors.accent, backgroundColor: colors.cardSoft }]}>
              <Icon name="create-outline" size={16} color={colors.accent} />
              <Text style={[styles.manageButtonText, { color: colors.accent }]}>
                Manage dependencies
              </Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}

      <Modal
        visible={manageVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setManageVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Task Dependencies</Text>
            <Text style={[styles.modalSubtitle, { color: colors.muted }]}>
              This task depends on completing the following tasks first.
            </Text>

            {selectedIds.length > 0 ? (
              <View style={styles.selectedBlock}>
                <Text style={[styles.subHeading, { color: colors.text }]}>
                  Selected ({selectedIds.length}):
                </Text>
                {selectedIds.map(id => (
                  <View key={`selected-${id}`} style={styles.row}>
                    <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                      {titleById[id] || `Task ${id}`}
                    </Text>
                    <TouchableOpacity
                      onPress={() => toggleSelected(id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${titleById[id] || 'task'}`}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Icon name="close-circle" size={20} color={colors.dangerText} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}

            {candidatesLoading ? (
              <View style={styles.centerRow}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={[styles.mutedText, { color: colors.muted }]}>Loading tasks…</Text>
              </View>
            ) : candidatesError ? (
              <View>
                <Text style={[styles.errorText, { color: colors.dangerText }]}>{candidatesError}</Text>
                <TouchableOpacity onPress={openManage} accessibilityRole="button">
                  <Text style={[styles.retryText, { color: colors.accent }]}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : candidates.length === 0 ? (
              <Text style={[styles.mutedText, { color: colors.muted }]}>
                No other tasks are available in this list yet. Create the prerequisite task first,
                then link it here.
              </Text>
            ) : (
              <ScrollView style={styles.candidateList}>
                {candidates.map(candidate => {
                  const id = Number(candidate.id);
                  const checked = selectedIds.includes(id);
                  return (
                    <TouchableOpacity
                      key={`candidate-${id}`}
                      onPress={() => toggleSelected(id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      style={styles.row}>
                      <Icon
                        name={checked ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={checked ? colors.accent : colors.muted}
                      />
                      <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
                        {candidate.title}
                      </Text>
                      {renderStatusChip(candidate)}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setManageVisible(false)}
                disabled={saving}
                accessibilityRole="button"
                style={[styles.modalButton, { borderColor: colors.border }]}>
                <Text style={[styles.modalButtonText, { color: colors.muted }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={saveManage}
                disabled={saving || candidatesLoading}
                accessibilityRole="button"
                style={[styles.modalButton, styles.modalSaveButton, { backgroundColor: colors.accent }]}>
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={[styles.modalButtonText, { color: '#FFFFFF' }]}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

/**
 * Small amber BLOCKED badge for task cards (Home / Group
 * dashboards). Renders nothing for unblocked tasks. The pill
 * colour works on both themes, like the existing forwarded /
 * recurring badges on those cards.
 *
 * Optional: `message` replaces the short reason and is shown in
 * full; `messageStyle` restyles that line.
 */
export const BlockedTaskBadge = ({ task, style, message, messageStyle }) => {
  if (!isTaskBlocked(task)) return null;
  const reason = message || blockedReasonText(task);
  return (
    <View style={[badgeStyles.wrap, style]}>
      <View style={badgeStyles.pill}>
        <Icon name="lock-closed" size={11} color="#92400E" />
        <Text style={badgeStyles.pillText}>BLOCKED</Text>
      </View>
      {reason ? (
        <Text
          style={[badgeStyles.reason, messageStyle]}
          numberOfLines={message ? undefined : 2}
        >
          {reason}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { padding: 18, borderRadius: 16, borderWidth: 1, marginTop: 12, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.6, flex: 1 },
  centerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  mutedText: { fontSize: 13, lineHeight: 18 },
  errorText: { fontSize: 13, lineHeight: 18 },
  retryText: { fontSize: 13, fontWeight: '700', paddingVertical: 8 },
  availabilityBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 11, padding: 12 },
  availabilityText: { fontSize: 13, fontWeight: '700', flex: 1, lineHeight: 18 },
  subHeading: { fontSize: 13, fontWeight: '700', marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 7 },
  rowIndex: { fontSize: 13, fontWeight: '700', width: 18 },
  rowTitle: { fontSize: 14, flex: 1 },
  dependentStatus: { fontSize: 12 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  statusChipText: { fontSize: 11, fontWeight: '800' },
  manageButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 11, paddingVertical: 11 },
  manageButtonText: { fontSize: 14, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { maxHeight: '88%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 20, paddingBottom: 28 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSubtitle: { fontSize: 13, lineHeight: 18, marginTop: 4, marginBottom: 10 },
  selectedBlock: { marginBottom: 8 },
  candidateList: { maxHeight: 340 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  modalButton: { flex: 1, borderWidth: 1, borderRadius: 11, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  modalSaveButton: { borderWidth: 0 },
  modalButtonText: { fontSize: 14, fontWeight: '800' },
});

const badgeStyles = StyleSheet.create({
  wrap: { gap: 3, marginTop: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: '#FEF3C7', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: 11, fontWeight: '800', color: '#92400E', letterSpacing: 0.4 },
  reason: { fontSize: 12, lineHeight: 16, color: '#B45309' },
});

export default TaskDependenciesCard;
