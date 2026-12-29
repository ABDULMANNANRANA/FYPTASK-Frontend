// Wall-clock helpers. A WALL DATE is a JS Date whose LOCAL fields equal the
// Pakistan wall clock (see utils/appTime.js). API due dates/times are wall values.
import { instantFromWallDate } from './appTime';

export const dateOnlyString = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Due date + time as a WALL DATE (local fields = PKT wall clock). */
export const parseTaskDate = (dateValue, timeValue) => {
  const datePart = String(dateValue || '').slice(0, 10);
  const timePart = String(timeValue || '00:00:00').slice(0, 8);
  const parsed = new Date(`${datePart}T${timePart.length === 5 ? `${timePart}:00` : timePart}`);
  return parsed;
};

/**
 * Due date + time as an INSTANT, for comparing against Date.now().
 * Invalid input yields an Invalid Date (getTime() is NaN), never null.
 */
export const parseTaskInstant = (dateValue, timeValue) =>
  instantFromWallDate(parseTaskDate(dateValue, timeValue)) ?? new Date(NaN);
