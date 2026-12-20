import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../context/ThemeContext';
import {
  REPEAT_OPTIONS,
  RECURRENCE_TYPES,
  WEEKDAYS,
  changeRecurrenceType,
  clampDayOfMonth,
  defaultRecurrence,
  recurrenceValidationMessage,
  toggleRecurrenceDay,
} from '../utils/recurrence';

// ============================================================
// REPEAT TASK PICKER
//
// Reused by the task creation form and the edit-recurrence screen so the
// control looks and behaves the same in both places. Styling deliberately
// mirrors the existing "Task type" rows in AddTaskForm (same pill shape,
// same theme colours) — nothing new is introduced visually.
//
// value    {{ type: 'none'|'Daily'|'Weekly'|'Monthly', days: number[], dayOfMonth: number }}
// onChange nextValue => void
// date     the task's due date, used to pre-fill sensible defaults
// ============================================================

const RecurrencePicker = ({ value, onChange, date, disabled = false, showLabel = true }) => {
  const { theme } = useTheme();

  const text = theme.text || '#0F172A';
  const muted = theme.subText || '#64748B';
  const primary = theme.primary || '#0284C7';
  const border = theme.border || '#D8E1EA';
  const surface = theme.card || '#FFFFFF';
  const input = theme.inputBg || '#F8FAFC';
  const isDark = theme.bg === '#121212' || theme.bg === '#000000';

  const state = value || defaultRecurrence(date);
  const warning = recurrenceValidationMessage(state);

  const pickType = option => {
    if (disabled) return;
    onChange(changeRecurrenceType(state, option.key, date));
  };

  return (
    <View>
      {showLabel ? (
        <Text style={[styles.label, { color: text }]}>Repeat Task</Text>
      ) : null}

      <View style={styles.optionRow}>
        {REPEAT_OPTIONS.map(option => {
          const active = (state.type || 'none') === option.key;

          return (
            <TouchableOpacity
              key={option.key}
              testID={`repeat-${option.key}`}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              onPress={() => pickType(option)}
              style={[
                styles.option,
                {
                  borderColor: active ? primary : border,
                  backgroundColor: active ? (isDark ? '#0C4A6E' : '#E0F2FE') : input,
                },
              ]}
            >
              <Icon name={option.icon} size={19} color={active ? primary : muted} />
              <Text style={[styles.optionLabel, { color: active ? primary : muted }]}>
                {option.short}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ---------------- Weekly: weekday selection ---------------- */}
      {state.type === RECURRENCE_TYPES.WEEKLY ? (
        <View style={styles.section}>
          <Text style={[styles.helper, { color: muted }]}>
            Select one or more days. The task repeats on every selected day.
          </Text>
          <View style={styles.dayRow}>
            {WEEKDAYS.map(day => {
              const selected = (state.days || []).includes(day.value);

              return (
                <TouchableOpacity
                  key={day.value}
                  testID={`repeat-day-${day.value}`}
                  accessibilityRole="checkbox"
                  accessibilityLabel={day.long}
                  accessibilityState={{ checked: selected, disabled }}
                  disabled={disabled}
                  onPress={() => onChange(toggleRecurrenceDay(state, day.value))}
                  style={[
                    styles.dayChip,
                    {
                      borderColor: selected ? primary : border,
                      backgroundColor: selected ? primary : input,
                    },
                  ]}
                >
                  <Text style={[styles.dayChipText, { color: selected ? '#FFFFFF' : muted }]}>
                    {day.short}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* ---------------- Monthly: day of month ---------------- */}
      {state.type === RECURRENCE_TYPES.MONTHLY ? (
        <View style={styles.section}>
          <Text style={[styles.helper, { color: muted }]}>
            Pick the day of the month. Shorter months use their last valid day.
          </Text>
          <View style={styles.monthGrid}>
            {Array.from({ length: 31 }, (unused, index) => index + 1).map(day => {
              const selected = clampDayOfMonth(state.dayOfMonth) === day;

              return (
                <TouchableOpacity
                  key={day}
                  testID={`repeat-month-day-${day}`}
                  accessibilityRole="radio"
                  accessibilityLabel={`Day ${day}`}
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => onChange({ ...state, dayOfMonth: day })}
                  style={[
                    styles.monthCell,
                    {
                      borderColor: selected ? primary : border,
                      backgroundColor: selected ? primary : input,
                    },
                  ]}
                >
                  <Text style={[styles.monthCellText, { color: selected ? '#FFFFFF' : muted }]}>
                    {day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.helper, { color: muted, marginTop: 8 }]}>
            Example: day 31 repeats on 30 April and 28/29 February.
          </Text>
        </View>
      ) : null}

      {warning ? <Text style={styles.error}>{warning}</Text> : null}

      {state.type === 'none' ? (
        <View style={[styles.note, { borderColor: border, backgroundColor: surface }]}>
          <Icon name="information-circle-outline" size={17} color={primary} />
          <Text style={[styles.noteText, { color: muted }]}>
            This task happens once. Choose Daily, Weekly or Monthly to have the next one
            created automatically when you complete this one.
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '700', marginBottom: 9 },
  optionRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  option: {
    flex: 1,
    borderRadius: 11,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 5,
  },
  optionLabel: { fontSize: 11, fontWeight: '700' },
  section: { marginBottom: 6 },
  helper: { fontSize: 12, lineHeight: 18, marginBottom: 9 },
  dayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 6 },
  dayChip: {
    minWidth: 44,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  dayChipText: { fontSize: 12, fontWeight: '700' },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  monthCell: {
    width: 38,
    height: 38,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCellText: { fontSize: 12, fontWeight: '700' },
  error: { color: '#DC2626', fontSize: 12, lineHeight: 18, marginTop: 4 },
  note: {
    flexDirection: 'row',
    gap: 9,
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 4,
    alignItems: 'flex-start',
  },
  noteText: { flex: 1, lineHeight: 18, fontSize: 12 },
});

export default RecurrencePicker;