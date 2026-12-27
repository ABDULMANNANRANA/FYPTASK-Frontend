/**
 * ============================================================
 * APP TIME — UTCl instants rendered in Pakistan Standard Time
 * ============================================================
 *
 * The backend now stores every INSTANT in UTC (Services/AppClock.cs on the API
 * side). Those values must be shown to the user in Pakistan time, and they must
 * be shown the same way regardless of the phone's own timezone setting — a
 * student who travels or whose phone is set to UTC must not see deadlines shift.
 *
 * WHY NOT Intl.DateTimeFormat WITH A timeZone?
 *   Hermes ships a reduced ICU on Android. Intl is present but timeZone support
 *   is not guaranteed on every build, and a missing timeZone silently falls back
 *   to the device zone - the exact bug this file exists to prevent.
 *
 *   Asia/Karachi is a fixed UTC+05:00 offset and has never observed DST, so
 *   converting is exact arithmetic: add five hours and read the UTC fields.
 *   That is provably correct here and does not depend on any locale data.
 *
 * WALL-CLOCK VALUES ARE NOT HANDLED HERE.
 *   Tasks.DueDate / DueTime and recurrence dates are stored as the user's local
 *   wall clock on purpose (see src/utils/taskDates.js, which already parses them
 *   as device-local times). Do not run those through this module: they are not
 *   instants and must not be shifted.
 * ============================================================
 */

export const APP_TIMEZONE = 'Asia/Karachi';
export const APP_TIMEZONE_LABEL = 'PKT';
export const APP_UTC_OFFSET_MINUTES = 5 * 60;

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Parses a value that represents an INSTANT.
 * Accepts a Date, an ISO-8601 string (with or without a zone suffix, both of
 * which the API produces), or epoch milliseconds. Returns null when unusable.
 */
export const parseInstant = value => {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  if (typeof value === 'number') {
    const fromNumber = new Date(value);
    return Number.isNaN(fromNumber.getTime()) ? null : fromNumber;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();

    // A timestamp with no zone designator is treated as UTC: every instant the
    // API emits is UTC. ('.NET' serialises without a suffix when the
    // DateTimeKind is Unspecified, which some of the legacy columns still are.)
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    const withZone = hasZone
      ? trimmed
      : /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed)
        ? `${trimmed.replace(' ', 'T')}Z`
        : trimmed;

    const parsed = new Date(withZone);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
};

/** The UTC instant shifted into Pakistan wall-clock fields. */
const pktParts = instant => {
  const date = instant instanceof Date ? instant : parseInstant(instant);
  if (!date) return null;

  const shifted = new Date(date.getTime() + APP_UTC_OFFSET_MINUTES * 60 * 1000);

  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
};

const pad = n => String(n).padStart(2, '0');

const to12Hour = hour => {
  const suffix = hour < 12 ? 'AM' : 'PM';
  const value = hour % 12 === 0 ? 12 : hour % 12;
  return { value, suffix };
};

/**
 * "27 Dec 2026, 5:15 PM" — the format the existing screens already use.
 * Returns '' for unusable input so callers can render it directly.
 */
export const formatPktDateTime = value => {
  const p = pktParts(value);
  if (!p) return '';

  const { value: hour, suffix } = to12Hour(p.hour);

  return `${p.day} ${MONTHS[p.month]} ${p.year}, ${hour}:${pad(p.minute)} ${suffix}`;
};

/** "5:15 PM" */
export const formatPktTime = value => {
  const p = pktParts(value);
  if (!p) return '';

  const { value: hour, suffix } = to12Hour(p.hour);

  return `${hour}:${pad(p.minute)} ${suffix}`;
};

/** "27 Dec 2026" */
export const formatPktDate = value => {
  const p = pktParts(value);
  if (!p) return '';

  return `${p.day} ${MONTHS[p.month]} ${p.year}`;
};

/**
 * Compact relative form for notification lists: "2m ago", "3h ago",
 * "Yesterday, 4:20 PM", then falls back to a full date.
 */
export const formatPktRelative = value => {
  const instant = parseInstant(value);
  if (!instant) return '';

  const diffMs = Date.now() - instant.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);

  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return `Yesterday, ${formatPktTime(instant)}`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return formatPktDateTime(instant);
};

/**
 * Milliseconds remaining until an instant (negative when already past).
 * Used by the assignment countdown so it is computed from the server's UTC
 * deadline rather than trusting the phone's frame timing.
 */
export const millisUntil = value => {
  const instant = parseInstant(value);
  if (!instant) return 0;

  return instant.getTime() - Date.now();
};

/** Countdown label: "1:59" or "Expired". */
export const formatCountdown = value => {
  const remaining = millisUntil(value);

  if (remaining <= 0) return 'Expired';

  const totalSeconds = Math.floor(remaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${pad(seconds)}`;
};