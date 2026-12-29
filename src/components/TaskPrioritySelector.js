import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from '@react-native-vector-icons/ionicons';

import {
  TASK_PRIORITY_OPTIONS,
  normalizeTaskPriority,
  taskPriorityMeta,
} from '../utils/taskPriority';

/**
 * ============================================================
 * TASK PRIORITY SELECTOR  (shared)
 * ============================================================
 * Low / Medium / High picker used by the Add Task form and by all
 * three Edit screens, so the wording, the colours and the payload
 * value can never drift between screens.
 *
 * Colours are passed in (cardBg / inputBg / borderColor / textColor /
 * subTextColor) because the Edit screens use their own theme palette
 * instead of the app-wide ThemeContext one.
 * ============================================================
 */
const TaskPrioritySelector = ({
  value,
  onChange,
  disabled = false,
  cardBg,
  inputBg,
  borderColor,
  textColor,
  subTextColor,
  title = 'PRIORITY',
}) => {
  const current = normalizeTaskPriority(value);

  return (
    <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
      <Text style={[styles.label, { color: textColor }]}>{title}</Text>

      <View style={styles.row}>
        {TASK_PRIORITY_OPTIONS.map(option => {
          const active = current === option.value;

          return (
            <TouchableOpacity
              key={option.value}
              testID={`task-priority-${option.value}`}
              accessibilityRole="radio"
              accessibilityLabel={`${option.label} priority`}
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              activeOpacity={0.8}
              onPress={() => onChange && onChange(option.value)}
              style={[
                styles.option,
                {
                  borderColor: active ? option.color : borderColor,
                  backgroundColor: inputBg,
                },
              ]}
            >
              <Icon
                name={active ? 'flag' : 'flag-outline'}
                size={19}
                color={active ? option.color : subTextColor}
              />

              <Text
                style={[
                  styles.optionText,
                  { color: active ? option.color : subTextColor },
                ]}
              >
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[styles.hint, { color: subTextColor }]}>
        {taskPriorityMeta(current).hint}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },

  label: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 10,
  },

  row: { flexDirection: 'row', gap: 8 },

  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingVertical: 10,
  },

  optionText: { fontSize: 13, fontWeight: '800' },

  hint: { fontSize: 11, marginTop: 9, lineHeight: 16 },
});

export default TaskPrioritySelector;
