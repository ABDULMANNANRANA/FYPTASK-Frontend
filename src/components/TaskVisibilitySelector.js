import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from '@react-native-vector-icons/ionicons';
import { TASK_VISIBILITY_OPTIONS, taskVisibilityMeta } from '../utils/taskVisibility';

/**
 * Task Visibility — Everyone / My Groups / Selected People.
 *
 * Visual/interaction clone of AddTaskForm.js's existing Priority card
 * section (3 selectable cards), extracted so it can be reused unchanged
 * on the Add Task form AND the two task detail screens (where it edits
 * an existing task's visibility inline, the same way the Priority pill
 * already does). Colors are passed in as props rather than computed
 * here, so it always matches whichever screen's own theme fallbacks it
 * is dropped into.
 */
const TaskVisibilitySelector = ({
  value,
  onChange,
  disabled,
  onRequestSelectPeople,
  selectedCount = 0,
  text,
  muted,
  primary,
  border,
  input,
}) => {
  const current = taskVisibilityMeta(value);

  return (
    <View>
      <View style={styles.row}>
        {TASK_VISIBILITY_OPTIONS.map(option => {
          const active = current.value === option.value;

          return (
            <TouchableOpacity
              key={option.value}
              testID={`task-visibility-${option.value}`}
              accessibilityRole="radio"
              accessibilityLabel={`${option.label} visibility`}
              accessibilityState={{ selected: active, disabled: !!disabled }}
              disabled={disabled}
              onPress={() => {
                onChange(option.value);

                if (option.value === 'Selected' && onRequestSelectPeople) {
                  onRequestSelectPeople();
                }
              }}
              style={[
                styles.option,
                { borderColor: active ? primary : border, backgroundColor: input },
              ]}
            >
              <Icon name={option.icon} size={20} color={active ? primary : muted} />
              <Text style={[styles.optionLabel, { color: active ? primary : muted }]}>
                {option.label}
              </Text>
              {option.value === 'Selected' && active && selectedCount > 0 ? (
                <Text style={[styles.optionCount, { color: primary }]}>
                  {selectedCount} selected
                </Text>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[styles.helper, { color: muted }]}>{current.hint}</Text>

      {current.value === 'Selected' ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Choose people who can see this task"
          disabled={disabled}
          onPress={onRequestSelectPeople}
          style={[styles.chooseButton, { borderColor: border }]}
        >
          <Icon name="person-add-outline" size={18} color={primary} />
          <Text style={[styles.chooseButtonText, { color: primary }]}>
            {selectedCount > 0
              ? `Change selected people (${selectedCount})`
              : 'Choose people'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  option: {
    flex: 1,
    borderRadius: 11,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
  },
  optionLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  optionCount: { fontSize: 10, fontWeight: '700', textAlign: 'center' },
  helper: { fontSize: 12, lineHeight: 19, marginBottom: 10 },
  chooseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 11,
    paddingVertical: 11,
  },
  chooseButtonText: { fontSize: 13, fontWeight: '700' },
});

export default TaskVisibilitySelector;
