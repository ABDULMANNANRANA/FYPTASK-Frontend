import { wallDateFromInstant } from '../../utils/appTime';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import Ionicons from '@react-native-vector-icons/ionicons';

import { apiClient } from '../../utils/apiClient';
import { useTheme } from '../../context/ThemeContext';

/**
 * ============================================================
 * TASK PREFERENCES  (Settings -> Preferences -> Task Preferences)
 * ============================================================
 * PDF scenario screen. Five controls:
 *
 *   1. Dropdown  Select Priority      Low / Medium / High
 *   2. Checkbox  Enable Reminder      ON / OFF
 *   3. Radio     Task Type            Personal / Group
 *   4. Button    Save Preferences     -> POST /api/TaskPreference
 *   5. List      Saved Preferences    -> GET  /api/TaskPreference
 *
 * Everything is scoped to the logged-in user by the backend (the
 * JWT is attached by apiClient), so two members on the same phone
 * never see each other's preferences.
 *
 * The dropdown is a plain press-to-expand list - the same pattern
 * the Settings screen already uses for "Alarm Snooze Interval" - so
 * NO new native dependency is needed (no rebuild / pod install).
 * ============================================================
 */

const PRIORITY_OPTIONS = [
  {
    value: 'Low',
    label: 'Low',
    hint: 'Can wait. Nothing urgent.',
    color: '#22C55E',
  },
  {
    value: 'Medium',
    label: 'Medium',
    hint: 'Normal importance (default).',
    color: '#F59E0B',
  },
  {
    value: 'High',
    label: 'High',
    hint: 'Do it first. Shown on top of the list.',
    color: '#EF4444',
  },
];

const TASK_TYPE_OPTIONS = [
  {
    value: 'Personal',
    label: 'Personal Task',
    hint: 'The task stays private - only you can see it.',
  },
  {
    value: 'Group',
    label: 'Group Task',
    hint: 'The task is shared with one of your groups.',
  },
];

const PRIORITY_COLORS = {
  Low: '#22C55E',
  Medium: '#F59E0B',
  High: '#EF4444',
};

const TaskPreferences = ({ navigation }) => {
  const { isDark } = useTheme();

  // Same palette as SettingScreen, so the screen looks native to the app.
  const colors = isDark
    ? {
        bg: '#17231F',
        card: '#26352E',
        text: '#F0F5F1',
        muted: '#ADBEB3',
        border: '#3A4A40',
        accent: '#78C2BC',
        header: '#304139',
      }
    : {
        bg: '#C9D7E8',
        card: '#F5F2E8',
        text: '#26382F',
        muted: '#66766B',
        border: '#D6DCCE',
        accent: '#6DAEB1',
        header: '#F2F4E9',
      };

  // ---- Form state (the 3 inputs) ----
  const [priority, setPriority] = useState('Medium');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [taskType, setTaskType] = useState('Personal');

  // ---- List state ----
  const [items, setItems] = useState([]);
  const [activeId, setActiveId] = useState(null);

  // ---- UI state ----
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Guards double-taps on Save / Delete (mobile networks are slow and
  // users tap twice) and ignores responses after the screen is gone.
  const lock = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    return () => {
      alive.current = false;
    };
  }, []);

  /**
   * Loads the active default + the full saved list in one call.
   * If nothing was ever saved the form keeps its own defaults
   * (Medium / reminder off / Personal).
   */
  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');

    try {
      const response = await apiClient('/TaskPreference');

      if (!alive.current) return;

      const data = response?.data || {};
      const list = Array.isArray(data.items) ? data.items : [];
      const active =
        data.active || list.find(item => item.isActive) || null;

      setItems(list);
      setActiveId(active?.id ?? null);

      if (active) {
        setPriority(active.priority || 'Medium');
        setReminderEnabled(active.reminderEnabled === true);
        setTaskType(active.taskType || 'Personal');
      }
    } catch (failure) {
      if (!alive.current) return;

      setError(
        failure?.message ||
          'Could not load your task preferences. Check your connection.'
      );
    } finally {
      if (alive.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load({ silent: true });
  }, [load]);

  /** Save button -> POST. Server deactivates the old row, adds the new one. */
  const savePreferences = async () => {
    if (lock.current) return;

    lock.current = true;
    setSaving(true);
    setError('');
    setDropdownOpen(false);

    try {
      const response = await apiClient('/TaskPreference', {
        method: 'POST',
        body: JSON.stringify({
          priority,
          reminderEnabled,
          taskType,
        }),
      });

      if (!alive.current) return;

      const data = response?.data || {};
      const list = Array.isArray(data.items) ? data.items : [];
      const active =
        data.active || list.find(item => item.isActive) || null;

      setItems(list);
      setActiveId(active?.id ?? null);

      Alert.alert(
        'Saved',
        `${priority} – Reminder ${reminderEnabled ? 'ON' : 'OFF'} – ${taskType}`,
        [{ text: 'OK' }]
      );
    } catch (failure) {
      if (!alive.current) return;

      setError(
        failure?.message || 'Could not save your preferences. Please try again.'
      );
    } finally {
      if (alive.current) setSaving(false);
      lock.current = false;
    }
  };

  /** Delete one saved set (with confirmation, because it is destructive). */
  const confirmDelete = item => {
    if (saving || deletingId !== null) return;

    Alert.alert(
      'Delete preference?',
      `"${item.summary || item.priority}" will be removed from your list.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deletePreference(item.id),
        },
      ]
    );
  };

  const deletePreference = async id => {
    if (deletingId !== null) return;

    setDeletingId(id);
    setError('');

    try {
      const response = await apiClient(`/TaskPreference/${id}`, {
        method: 'DELETE',
      });

      if (!alive.current) return;

      const data = response?.data || {};
      const list = Array.isArray(data.items) ? data.items : [];
      const active =
        data.active || list.find(item => item.isActive) || null;

      setItems(list);
      setActiveId(active?.id ?? null);

      // If the active default was removed, reflect the promoted row
      // straight away so the form never shows a stale value.
      if (active) {
        setPriority(active.priority || 'Medium');
        setReminderEnabled(active.reminderEnabled === true);
        setTaskType(active.taskType || 'Personal');
      }
    } catch (failure) {
      if (!alive.current) return;

      setError(
        failure?.message || 'Could not delete that preference. Please try again.'
      );
    } finally {
      if (alive.current) setDeletingId(null);
    }
  };

  const selectedPriority =
    PRIORITY_OPTIONS.find(option => option.value === priority) ||
    PRIORITY_OPTIONS[1];

  const busy = saving || deletingId !== null;
  const listEmpty = !loading && items.length === 0;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.bg }]}
      edges={['top', 'bottom']}
    >
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.header}
      />

      {/* ---------------- HEADER ---------------- */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.header,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity
          testID="task-preferences-back"
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>

        <Text style={[styles.headerTitle, { color: colors.text }]}>
          Task Preferences
        </Text>

        <TouchableOpacity
          testID="task-preferences-refresh"
          accessibilityRole="button"
          accessibilityLabel="Refresh preferences"
          disabled={loading || busy}
          style={styles.backBtn}
          onPress={() => load()}
        >
          <Ionicons
            name="refresh"
            size={20}
            color={loading || busy ? colors.muted : colors.text}
          />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        {/* ---------------- ERROR ---------------- */}
        {error ? (
          <TouchableOpacity
            testID="task-preferences-error"
            accessibilityRole="button"
            onPress={() => load()}
            style={[
              styles.errorBox,
              { backgroundColor: colors.card, borderColor: '#EF4444' },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color="#EF4444" />

            <Text style={[styles.errorText, { color: colors.text }]}>
              {error} Tap to retry.
            </Text>
          </TouchableOpacity>
        ) : null}

        {/* ---------------- 1. DROPDOWN: PRIORITY ---------------- */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Task Priority
          </Text>

          <Text style={[styles.cardHint, { color: colors.muted }]}>
            Default priority used when you create a new task.
          </Text>

          {/* Closed state = the dropdown control itself */}
          <TouchableOpacity
            testID="task-preferences-priority-dropdown"
            accessibilityRole="button"
            accessibilityLabel={`Task priority, currently ${selectedPriority.label}`}
            accessibilityState={{ expanded: dropdownOpen, disabled: busy }}
            disabled={busy}
            activeOpacity={0.8}
            onPress={() => setDropdownOpen(open => !open)}
            style={[
              styles.dropdown,
              { borderColor: colors.border, backgroundColor: colors.bg },
              busy && styles.disabled,
            ]}
          >
            <View style={styles.dropdownLeft}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: selectedPriority.color },
                ]}
              />

              <Text style={[styles.dropdownValue, { color: colors.text }]}>
                {selectedPriority.label}
              </Text>
            </View>

            <Ionicons
              name={dropdownOpen ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.muted}
            />
          </TouchableOpacity>

          {/* Expanded state = the option list */}
          {dropdownOpen ? (
            <View
              style={[
                styles.options,
                { borderColor: colors.border, backgroundColor: colors.card },
              ]}
            >
              {PRIORITY_OPTIONS.map(option => {
                const isSelected = option.value === priority;

                return (
                  <TouchableOpacity
                    key={option.value}
                    testID={`task-preferences-priority-${option.value}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    disabled={busy}
                    activeOpacity={0.7}
                    onPress={() => {
                      setPriority(option.value);
                      setDropdownOpen(false);
                    }}
                    style={styles.option}
                  >
                    <View
                      style={[styles.dot, { backgroundColor: option.color }]}
                    />

                    <View style={styles.optionCopy}>
                      <Text style={[styles.optionLabel, { color: colors.text }]}>
                        {option.label}
                      </Text>

                      <Text
                        style={[styles.optionHint, { color: colors.muted }]}
                      >
                        {option.hint}
                      </Text>
                    </View>

                    {isSelected ? (
                      <Ionicons
                        name="checkmark"
                        size={18}
                        color={colors.accent}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
        </View>

        {/* ---------------- 2. CHECKBOX: REMINDER ---------------- */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Reminder
          </Text>

          <TouchableOpacity
            testID="task-preferences-reminder-checkbox"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: reminderEnabled }}
            accessibilityLabel="Enable reminder for new tasks"
            disabled={busy}
            activeOpacity={0.7}
            onPress={() => setReminderEnabled(value => !value)}
            style={[styles.checkboxRow, busy && styles.disabled]}
          >
            <Ionicons
              name={
                reminderEnabled
                  ? 'checkbox-outline'
                  : 'square-outline'
              }
              size={24}
              color={reminderEnabled ? colors.accent : colors.muted}
            />

            <View style={styles.optionCopy}>
              <Text style={[styles.checkboxLabel, { color: colors.text }]}>
                Enable Reminder
              </Text>

              <Text style={[styles.optionHint, { color: colors.muted }]}>
                {reminderEnabled
                  ? 'New tasks start with a reminder. ON'
                  : 'New tasks start without a reminder. OFF'}
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* ---------------- 3. RADIO: TASK TYPE ---------------- */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Task Type
          </Text>

          <Text style={[styles.cardHint, { color: colors.muted }]}>
            Which add-task flow should open by default.
          </Text>

          {TASK_TYPE_OPTIONS.map(option => {
            const isSelected = option.value === taskType;

            return (
              <TouchableOpacity
                key={option.value}
                testID={`task-preferences-type-${option.value}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={option.label}
                disabled={busy}
                activeOpacity={0.7}
                onPress={() => setTaskType(option.value)}
                style={[styles.radioRow, busy && styles.disabled]}
              >
                <Ionicons
                  name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={isSelected ? colors.accent : colors.muted}
                />

                <View style={styles.optionCopy}>
                  <Text style={[styles.optionLabel, { color: colors.text }]}>
                    {option.label}
                  </Text>

                  <Text style={[styles.optionHint, { color: colors.muted }]}>
                    {option.hint}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ---------------- 4. SAVE BUTTON ---------------- */}
        <TouchableOpacity
          testID="task-preferences-save"
          accessibilityRole="button"
          accessibilityLabel="Save Preferences"
          accessibilityState={{ disabled: busy, busy: saving }}
          disabled={busy}
          activeOpacity={0.85}
          onPress={savePreferences}
          style={[
            styles.saveBtn,
            { backgroundColor: colors.accent },
            busy && styles.disabled,
          ]}
        >
          {saving ? (
            <ActivityIndicator color="#12211B" />
          ) : (
            <>
              <Ionicons name="save-outline" size={18} color="#12211B" />

              <Text style={styles.saveText}>Save Preferences</Text>
            </>
          )}
        </TouchableOpacity>

        {/* ---------------- 5. LIST: SAVED PREFERENCES ---------------- */}
        <View style={styles.listHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Saved Preferences
          </Text>

          {items.length > 0 ? (
            <Text style={[styles.count, { color: colors.muted }]}>
              {items.length}
            </Text>
          ) : null}
        </View>

        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.accent} />

            <Text style={[styles.centerText, { color: colors.muted }]}>
              Loading your preferences…
            </Text>
          </View>
        ) : null}

        {listEmpty ? (
          <View
            style={[
              styles.emptyBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={28}
              color={colors.muted}
            />

            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              No preferences saved yet
            </Text>

            <Text style={[styles.centerText, { color: colors.muted }]}>
              Choose a priority, reminder and task type above, then tap
              Save Preferences.
            </Text>
          </View>
        ) : null}

        {items.map((item, index) => {
          const isActive = item.id === activeId || item.isActive === true;

          const summary =
            item.summary ||
            `${item.priority} – Reminder ${
              item.reminderEnabled ? 'ON' : 'OFF'
            } – ${item.taskType}`;

          return (
            <View
              key={String(item.id)}
              testID={`task-preferences-item-${item.id}`}
              style={[
                styles.listItem,
                {
                  backgroundColor: colors.card,
                  borderColor: isActive ? colors.accent : colors.border,
                },
              ]}
            >
              <View
                style={[styles.indexBadge, { borderColor: colors.border }]}
              >
                <Text style={[styles.indexText, { color: colors.text }]}>
                  {index + 1}
                </Text>
              </View>

              <View style={styles.listItemCopy}>
                <View style={styles.summaryRow}>
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor:
                          PRIORITY_COLORS[item.priority] || colors.muted,
                      },
                    ]}
                  />

                  <Text
                    style={[styles.summaryText, { color: colors.text }]}
                    numberOfLines={2}
                  >
                    {summary}
                  </Text>
                </View>

                <View style={styles.metaRow}>
                  {isActive ? (
                    <View
                      style={[
                        styles.activeBadge,
                        { backgroundColor: colors.accent },
                      ]}
                    >
                      <Text style={styles.activeBadgeText}>DEFAULT</Text>
                    </View>
                  ) : null}

                  <Text style={[styles.metaText, { color: colors.muted }]}>
                    {formatSavedAt(item.createdAt)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                testID={`task-preferences-delete-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Delete preference ${index + 1}`}
                disabled={busy}
                onPress={() => confirmDelete(item)}
                style={styles.deleteBtn}
              >
                {deletingId === item.id ? (
                  <ActivityIndicator size="small" color={colors.muted} />
                ) : (
                  <Ionicons
                    name="trash-outline"
                    size={18}
                    color={busy ? colors.muted : '#EF4444'}
                  />
                )}
              </TouchableOpacity>
            </View>
          );
        })}

        <Text style={[styles.footerNote, { color: colors.muted }]}>
          These preferences are stored against your account only. Other group
          members cannot see them.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
};

/** "28 Dec 2026, 04:15" – local time, tolerant of odd server values. */
const formatSavedAt = value => {
  if (!value) return '';

  const date = wallDateFromInstant(value);

  if (!date || Number.isNaN(date.getTime())) return '';

  const day = `${date.getDate()}`.padStart(2, '0');

  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  const hours = `${date.getHours()}`.padStart(2, '0');

  const minutes = `${date.getMinutes()}`.padStart(2, '0');

  return `${day} ${months[date.getMonth()]} ${date.getFullYear()}, ${hours}:${minutes}`;
};

const styles = StyleSheet.create({
  container: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },

  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitle: { fontSize: 17, fontWeight: '700' },

  content: { padding: 14, gap: 12, paddingBottom: 40 },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },

  errorText: { flex: 1, fontSize: 13 },

  card: { borderRadius: 14, borderWidth: 1, padding: 14 },

  cardTitle: { fontSize: 15, fontWeight: '700' },

  cardHint: { fontSize: 12, marginTop: 3, marginBottom: 12 },

  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },

  dropdownLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  dropdownValue: { fontSize: 15, fontWeight: '700' },

  dot: { width: 10, height: 10, borderRadius: 5 },

  options: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },

  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },

  optionCopy: { flex: 1, gap: 2 },

  optionLabel: { fontSize: 14, fontWeight: '700' },

  optionHint: { fontSize: 11, lineHeight: 15 },

  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },

  checkboxLabel: { fontSize: 14, fontWeight: '700' },

  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },

  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 15,
    marginTop: 2,
  },

  saveText: { fontSize: 15, fontWeight: '800', color: '#12211B' },

  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },

  sectionTitle: { fontSize: 15, fontWeight: '700' },

  count: { fontSize: 13, fontWeight: '700' },

  centerBox: { alignItems: 'center', gap: 8, paddingVertical: 24 },

  centerText: { fontSize: 12, lineHeight: 17, textAlign: 'center' },

  emptyBox: {
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 26,
    paddingHorizontal: 20,
  },

  emptyTitle: { fontSize: 14, fontWeight: '700' },

  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },

  indexBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  indexText: { fontSize: 12, fontWeight: '800' },

  listItemCopy: { flex: 1, gap: 6 },

  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  summaryText: { flex: 1, fontSize: 13, fontWeight: '700' },

  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  activeBadge: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },

  activeBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#12211B',
    letterSpacing: 0.4,
  },

  metaText: { fontSize: 10 },

  deleteBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },

  footerNote: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 14,
  },

  disabled: { opacity: 0.55 },
});

export default TaskPreferences;
