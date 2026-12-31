// Shared status rules for the Group Dashboard and Group History screens.
import { dateOnlyString, parseTaskInstant } from './taskDates';
import { wallDateFromInstant } from './appTime';

const normalizeStatus = status => String(status ?? '').trim().toLowerCase();

export const isDoneStatus = status => {
  const value = normalizeStatus(status);
  return value === 'done' || value === 'completed';
};

export const isExpiredStatus = status =>
  normalizeStatus(status) === 'expired';

export const isIgnoredStatus = status =>
  normalizeStatus(status) === 'ignored';

// Expired = marked Expired by the backend OR the deadline has passed while incomplete.
// Same rule the API uses: a task with a due time expires at that moment,
// a date-only task expires once its due day is over.
export const isExpiredTask = (task, now = new Date()) => {
  if (
    !task ||
    isDoneStatus(task.status) ||
    normalizeStatus(task.status) === 'cancelled'
  ) {
    return false;
  }

  if (isExpiredStatus(task.status)) {
    return true;
  }

  if (!task.dueDate) {
    return false;
  }

  if (!task.dueTime) {
    return String(task.dueDate).slice(0, 10) < dateOnlyString(wallDateFromInstant(now));
  }

  return parseTaskInstant(task.dueDate, task.dueTime).getTime() < now.getTime();
};