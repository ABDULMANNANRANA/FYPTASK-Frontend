// ============================================================
// RECURRING TASKS — shared helpers
//
// One place for the vocabulary used by the create form, the edit
// recurrence screen and the task details card, so the three of them can
// never disagree about what "Weekly on Monday" means.
//
// The API speaks ISO weekdays: 1 = Monday ... 7 = Sunday.
// JavaScript's Date uses 0 = Sunday ... 6 = Saturday, so every conversion
// goes through isoWeekday()/fromIsoWeekday() below and never inline.
// ============================================================

export const RECURRENCE_TYPES = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
};

export const WEEKDAYS = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 7, short: 'Sun', long: 'Sunday' },
];

// The four choices in the "Repeat Task" control. 'none' is the default and
// reproduces the pre-existing one-off task behaviour exactly.
export const REPEAT_OPTIONS = [
  { key: 'none', label: 'Does not repeat', short: 'Once', icon: 'remove-circle-outline' },
  { key: RECURRENCE_TYPES.DAILY, label: 'Daily', short: 'Daily', icon: 'today-outline' },
  { key: RECURRENCE_TYPES.WEEKLY, label: 'Weekly', short: 'Weekly', icon: 'calendar-outline' },
  { key: RECURRENCE_TYPES.MONTHLY, label: 'Monthly', short: 'Monthly', icon: 'calendar-number-outline' },
];

export const isoWeekday = date => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return 1;
  const day = date.getDay();
  return day === 0 ? 7 : day;
};

export const weekdayLongName = value =>
  WEEKDAYS.find(day => day.value === Number(value))?.long || '';

export const weekdayShortName = value =>
  WEEKDAYS.find(day => day.value === Number(value))?.short || '';

const normaliseDays = days =>
  [...new Set((Array.isArray(days) ? days : [])
    .map(value => Number(value))
    .filter(value => Number.isInteger(value) && value >= 1 && value <= 7))]
    .sort((a, b) => a - b);

export const clampDayOfMonth = value => {
  const day = Number(value);
  if (!Number.isInteger(day)) return 1;
  return Math.min(Math.max(day, 1), 31);
};

/**
 * Default state for a brand new task: no repetition, but the weekday and the
 * day of month are pre-filled from the picked due date so switching to
 * Weekly/Monthly never produces an invalid form.
 */
export const defaultRecurrence = date => ({
  type: 'none',
  days: [isoWeekday(date)],
  dayOfMonth: date instanceof Date ? date.getDate() : 1,
});

/**
 * Changing the type. Keeps whatever the user already picked and only fills
 * in a value when the new type has nothing usable yet.
 */
export const changeRecurrenceType = (state, type, date) => {
  const current = state || defaultRecurrence(date);
  const next = { ...current, type };

  if (type === RECURRENCE_TYPES.WEEKLY && normaliseDays(current.days).length === 0) {
    next.days = [isoWeekday(date)];
  }

  if (type === RECURRENCE_TYPES.MONTHLY && !current.dayOfMonth) {
    next.dayOfMonth = date instanceof Date ? date.getDate() : 1;
  }

  return next;
};

export const toggleRecurrenceDay = (state, day) => {
  const value = Number(day);
  const current = normaliseDays(state?.days);

  return {
    ...state,
    days: current.includes(value)
      ? current.filter(item => item !== value)
      : normaliseDays([...current, value]),
  };
};

/** Can this recurrence state be saved? Mirrors the API's validation. */
export const recurrenceIsValid = state => {
  if (!state || !state.type || state.type === 'none') return true;
  if (state.type === RECURRENCE_TYPES.WEEKLY) return normaliseDays(state.days).length > 0;
  if (state.type === RECURRENCE_TYPES.MONTHLY) {
    return normaliseDays([clampDayOfMonth(state.dayOfMonth)]).length > 0;
  }
  return true;
};

export const recurrenceValidationMessage = state => {
  if (recurrenceIsValid(state)) return '';
  if (state?.type === RECURRENCE_TYPES.WEEKLY) return 'Select at least one weekday.';
  if (state?.type === RECURRENCE_TYPES.MONTHLY) return 'Select a day of the month between 1 and 31.';
  return '';
};

/**
 * The extra fields for POST /Managment/task and PUT /Managment/{id}.
 * Returns {} for "does not repeat", so a non-recurring request payload is
 * byte-for-byte what it was before this feature existed.
 */
export const recurrencePayload = state => {
  if (!state || !state.type || state.type === 'none') return {};

  if (state.type === RECURRENCE_TYPES.WEEKLY) {
    return {
      recurrenceType: RECURRENCE_TYPES.WEEKLY,
      recurrenceDaysOfWeek: normaliseDays(state.days),
    };
  }

  if (state.type === RECURRENCE_TYPES.MONTHLY) {
    return {
      recurrenceType: RECURRENCE_TYPES.MONTHLY,
      recurrenceDayOfMonth: clampDayOfMonth(state.dayOfMonth),
    };
  }

  return { recurrenceType: state.type };
};

/** Turn the API's recurrence object back into picker state. */
export const recurrenceStateFromApi = (recurrence, fallbackDate) => {
  if (!recurrence || !recurrence.recurrenceType) return defaultRecurrence(fallbackDate);

  return {
    type: recurrence.recurrenceType,
    days: normaliseDays(recurrence.daysOfWeek).length
      ? normaliseDays(recurrence.daysOfWeek)
      : [isoWeekday(fallbackDate)],
    dayOfMonth: recurrence.dayOfMonth || (fallbackDate instanceof Date ? fallbackDate.getDate() : 1),
  };
};

/**
 * "Repeats every Monday", "Repeats monthly on the 15th", ...
 * The API sends a ready-made description; this is the offline fallback and
 * is also used for task cards that only carry the type.
 */
export const describeRecurrence = (recurrence, options = {}) => {
  if (!recurrence || !recurrence.recurrenceType) return '';

  const { includeStopped = true } = options;
  const stopped = includeStopped && recurrence.isActive === false ? ' (stopped)' : '';

  if (recurrence.description) return `${recurrence.description}${stopped}`;

  const type = recurrence.recurrenceType;
  const days = normaliseDays(recurrence.daysOfWeek);

  if (type === RECURRENCE_TYPES.DAILY) return `Repeats daily${stopped}`;

  if (type === RECURRENCE_TYPES.WEEKLY) {
    if (days.length === 0) return `Repeats weekly${stopped}`;
    if (days.length === 7) return `Repeats every day${stopped}`;

    const names = days.map(weekdayLongName);
    return names.length === 1
      ? `Repeats every ${names[0]}${stopped}`
      : `Repeats every ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}${stopped}`;
  }

  if (type === RECURRENCE_TYPES.MONTHLY) {
    if (!recurrence.dayOfMonth) return `Repeats monthly${stopped}`;
    return `Repeats monthly on the ${ordinal(recurrence.dayOfMonth)}${stopped}`;
  }

  return '';
};

export const ordinal = value => {
  const day = Number(value);
  if (!Number.isInteger(day)) return String(value);

  const suffix =
    day % 100 >= 11 && day % 100 <= 13
      ? 'th'
      : day % 10 === 1
        ? 'st'
        : day % 10 === 2
          ? 'nd'
          : day % 10 === 3
            ? 'rd'
            : 'th';

  return `${day}${suffix}`;
};

/** Short label for a task card chip: "Daily", "Weekly", "Monthly". */
export const recurrenceChipLabel = recurrence => {
  if (!recurrence || !recurrence.recurrenceType) return '';
  return recurrence.recurrenceType;
};