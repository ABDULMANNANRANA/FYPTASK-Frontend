/**
 * ============================================================
 * TASK PRIORITY  (per task — personal AND group)
 * ============================================================
 * One shared definition of the three allowed values so the Add Task
 * form, the Edit screens and both dashboards can never drift apart.
 *
 *   Low    -> green    "can wait"
 *   Medium -> orange   default
 *   High   -> red      "do it first", sorted to the top
 *
 * NOTE — this is NOT the same as Task Preferences
 * (src/screens/Tasks/TaskPreferences.js):
 *   * Task Preferences = that USER's default value, private.
 *   * Task priority    = THIS task's urgency, visible to every
 *                        member who can see the task.
 * ============================================================
 */

export const TASK_PRIORITY_OPTIONS = [
  {
    value: 'Low',
    label: 'Low',
    color: '#22C55E',
    hint: 'Can wait — nothing depends on it being done today.',
  },
  {
    value: 'Medium',
    label: 'Medium',
    color: '#F59E0B',
    hint: 'Normal importance.',
  },
  {
    value: 'High',
    label: 'High',
    color: '#EF4444',
    hint: 'Do it first — pushed to the top of the list.',
  },
];

export const DEFAULT_TASK_PRIORITY = 'Medium';

const BY_VALUE = TASK_PRIORITY_OPTIONS.reduce((map, option) => {
  map[option.value] = option;
  return map;
}, {});

/**
 * Accepts "high", " HIGH ", undefined… and always returns one of
 * Low / Medium / High so the UI can render unconditionally.
 */
export const normalizeTaskPriority = value => {
  const text = String(value ?? '').trim().toLowerCase();

  if (text === 'high') return 'High';

  if (text === 'low') return 'Low';

  return DEFAULT_TASK_PRIORITY;
};

/** Full option object (label, colour, hint) for a stored value. */
export const taskPriorityMeta = value => BY_VALUE[normalizeTaskPriority(value)];

/** Sort weight: High = 3, Medium = 2, Low = 1. */
export const taskPriorityWeight = value =>
  normalizeTaskPriority(value) === 'High'
    ? 3
    : normalizeTaskPriority(value) === 'Medium'
    ? 2
    : 1;

/**
 * Optional client-side sort used by the dashboards as a safety net.
 * The API already returns priority-first, so this only matters if a
 * cached/stale list is rendered (e.g. after an optimistic update).
 */
export const sortTasksByPriority = (tasks, compareWithinBand) => {
  const list = Array.isArray(tasks) ? [...tasks] : [];

  return list.sort((a, b) => {
    const delta = taskPriorityWeight(b?.priority) - taskPriorityWeight(a?.priority);

    if (delta !== 0) return delta;

    return typeof compareWithinBand === 'function'
      ? compareWithinBand(a, b)
      : 0;
  });
};
