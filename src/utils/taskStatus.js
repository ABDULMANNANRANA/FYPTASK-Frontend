// Shared status rules for the Group Dashboard and Group History screens.
import { dateOnlyString, parseTaskDate } from './taskDates';

const normalizeStatus = status => String(status ?? '').trim().toLowerCase();

export const isDoneStatus = status => {
  const value = normalizeStatus(status);
  return value === 'done' || value === 'completed';
};

// Expired = the deadline has passed and the task is still incomplete.
// Same rule the API uses for notifications: a task with a due time expires at
// that moment, a date-only task expires once its due day is over.
export const isExpiredTask = (task, now = new Date()) => {
  if (
    !task?.dueDate ||
    isDoneStatus(task.status) ||
    normalizeStatus(task.status) === 'cancelled'
  ) {
    return false;
  }

  if (!task.dueTime) {
    return String(task.dueDate).slice(0, 10) < dateOnlyString(now);
  }

  return parseTaskDate(task.dueDate, task.dueTime).getTime() < now.getTime();
};