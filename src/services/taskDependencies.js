import { Alert } from 'react-native';

import { apiClient } from '../utils/apiClient';

/**
 * Task Dependencies (Task 4) — API client.
 *
 * One common dependency system for Personal Tasks and Group
 * Tasks (single TaskDependencies table on the API). The server
 * owns every rule — scope (personal vs same group), permissions,
 * cycle detection and the blocked calculation; these helpers
 * only talk to it and read the fields it already puts on tasks
 * (`isBlocked`, `blockedReason`, `incompleteDependencies`, …).
 *
 *   GET    /api/Task/{taskId}/dependencies           full info
 *   POST   /api/Task/{taskId}/dependencies           add prerequisites
 *   PUT    /api/Task/{taskId}/dependencies           replace prerequisites
 *   DELETE /api/Task/dependencies/{dependencyId}     remove one link
 *   GET    /api/Task/dependency-candidates           eligible prerequisites
 */

export const getTaskDependencies = taskId =>
  apiClient(`/Task/${taskId}/dependencies`);

export const addTaskDependencies = (taskId, dependsOnTaskIds) =>
  apiClient(`/Task/${taskId}/dependencies`, {
    method: 'POST',
    body: JSON.stringify({ dependsOnTaskIds }),
  });

export const replaceTaskDependencies = (taskId, dependsOnTaskIds) =>
  apiClient(`/Task/${taskId}/dependencies`, {
    method: 'PUT',
    body: JSON.stringify({ dependsOnTaskIds }),
  });

export const removeTaskDependency = dependencyId =>
  apiClient(`/Task/dependencies/${dependencyId}`, { method: 'DELETE' });

export const getDependencyCandidates = ({ groupId = null, excludeTaskId = null } = {}) => {
  const params = [];
  if (groupId != null) params.push(`groupId=${encodeURIComponent(groupId)}`);
  if (excludeTaskId != null) params.push(`excludeTaskId=${encodeURIComponent(excludeTaskId)}`);
  return apiClient(`/Task/dependency-candidates${params.length ? `?${params.join('&')}` : ''}`);
};

// ------------------------------------------------------------
// Reading the calculated state the API puts on task objects.
// Task lists/details carry: isBlocked, blockedReason,
// dependencyCount, completedDependencyCount,
// incompleteDependencies [{ taskId, title, status, … }].
// `status` on the task itself is always the STORED status —
// blocked is effective-only and never replaces it.
// ------------------------------------------------------------

export const isTaskBlocked = task => task?.isBlocked === true;

export const incompletePrerequisites = task =>
  Array.isArray(task?.incompleteDependencies) ? task.incompleteDependencies : [];

export const blockedReasonText = task => {
  if (task?.blockedReason) return task.blockedReason;
  const incomplete = incompletePrerequisites(task);
  if (!incomplete.length) return null;
  if (incomplete.length === 1) return `${incomplete[0].title} is not completed.`;
  return `Waiting for: ${incomplete.map(item => item.title).join(', ')}.`;
};

export const blockedAlertMessage = task => {
  const incomplete = incompletePrerequisites(task);
  const lines = incomplete.length
    ? incomplete.map(item => `• ${item.title}`).join('\n')
    : blockedReasonText(task) || 'Complete its prerequisite tasks first.';
  return `You cannot complete this task yet.\n\nFirst complete:\n${lines}`;
};

/** The spec dialog shown before a blocked completion is even attempted. */
export const showBlockedAlert = task =>
  Alert.alert('Task is Blocked', blockedAlertMessage(task));
