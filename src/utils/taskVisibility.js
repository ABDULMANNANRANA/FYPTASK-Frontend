/**
 * ============================================================
 * TASK VISIBILITY  (Custom Task Privacy & Visibility Management)
 * ============================================================
 * One shared definition of the three allowed values so the Add Task
 * form and the task detail screens can never drift apart. Mirrors
 * src/utils/taskPriority.js's shape exactly.
 *
 *   Everyone -> widest: any other authenticated user may open this
 *               task directly (by its id), on top of the existing
 *               owner/assignee/group-member access, which never
 *               changes. It does NOT add this task to anyone else's
 *               Personal/Group/History/Dashboard lists.
 *   MyGroups -> anyone who shares a group with the task's owner.
 *   Selected -> only the people explicitly picked (+ the owner).
 *
 * "Selected" is the default — it is the backward-compatible,
 * zero-widening state: with nobody picked it behaves exactly like a
 * task created before this feature existed.
 * ============================================================
 */

export const TASK_VISIBILITY_OPTIONS = [
  {
    value: 'Everyone',
    label: 'Everyone',
    icon: 'earth-outline',
    hint: 'All eligible users can see this task.',
  },
  {
    value: 'MyGroups',
    label: 'My Groups',
    icon: 'people-outline',
    hint: 'Only members of your groups can see this task.',
  },
  {
    value: 'Selected',
    label: 'Selected People',
    icon: 'person-add-outline',
    hint: 'Only people you select can see this task.',
  },
];

export const DEFAULT_TASK_VISIBILITY = 'Selected';

const BY_VALUE = TASK_VISIBILITY_OPTIONS.reduce((map, option) => {
  map[option.value] = option;
  return map;
}, {});

/**
 * Accepts "everyone", " MYGROUPS ", undefined… and always returns one
 * of Everyone / MyGroups / Selected so the UI can render
 * unconditionally.
 */
export const normalizeTaskVisibility = value => {
  const text = String(value ?? '').trim().toLowerCase();

  if (text === 'everyone') return 'Everyone';

  if (text === 'mygroups') return 'MyGroups';

  return DEFAULT_TASK_VISIBILITY;
};

/** Full option object (label, icon, hint) for a stored value. */
export const taskVisibilityMeta = value => BY_VALUE[normalizeTaskVisibility(value)];
