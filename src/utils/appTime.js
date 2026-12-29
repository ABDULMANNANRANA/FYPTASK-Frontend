/**
 * ============================================================
 * APP TIME — every time in the app is Pakistan Standard Time (PKT)
 * ============================================================
 *
 * The backend (Services/AppClock.cs) reads and writes every timestamp as
 * Pakistan wall-clock time. Its JSON output carries "+05:00", and values it
 * receives without a zone are read as PKT. This module is the frontend side
 * of that contract. Two kinds of value exist:
 *
 *   INSTANT    A moment that happened or is scheduled (sentAt, expiresAtUtc,
 *              responseDeadline, wakeAt). Stored as a real JS Date. Shown
 *              in PKT with formatPkt* helpers.
 *
 *   WALL DATE  A calendar/clock value the user chose (due date, due time,
 *              recurrence day, attendance window). Stored as a JS Date whose
 *              LOCAL fields equal the PKT wall clock. That keeps pickers,
 *              getHours()/getDate() and dateOnlyString() correct on any
 *              phone, whatever its zone. Convert with wallDateFromInstant /
 *              instantFromWallDate at the edges.
 *
 * WHY NOT Intl.DateTimeFormat WITH A timeZone?
 *   Hermes ships a reduced ICU on some Android builds, and a missing timeZone
 *   silently falls back to the device zone. Asia/Karachi is a fixed UTC+05:00
 *   offset with no DST, so conversion is exact arithmetic.
 * ============================================================
 */

export const APP_TIMEZONE = 'Asia/Karachi';
export const APP_TIMEZONE_LABEL = 'PKT';
export const APP_UTC_OFFSET_MINUTES = 5 * 60;

const OFFSET_MS = APP_UTC_OFFSET_MINUTES * 60 * 1000;

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const pad = n => String(n).padStart(2, '0');

/**
 * Parses a value that represents an INSTANT.
 * Accepts a Date, an ISO-8601 string (with or without a zone), or epoch ms.
 * A string with no zone designator is PKT wall clock, matching the backend.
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
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);

    if (hasZone) {
      const parsed = new Date(trimmed);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    // Zone-less: PKT wall clock, as the backend sends it.
    const wall = parseWallString(trimmed);
    return wall ? instantFromWallDate(wall) : null;
  }

  return null;
};

/**
 * Parses a zone-less "YYYY-MM-DD", "YYYY-MM-DDTHH:mm" or "...:ss" string as a
 * WALL DATE (local fields = the typed values). Returns null when unusable.
 */
export const parseWallString = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(value || '').trim());
  if (!match) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0'] = match;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), 0);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** The PKT wall clock of an instant, as a WALL DATE (local fields = PKT). */
export const wallDateFromInstant = value => {
  const instant = parseInstant(value);
  if (!instant) return null;
  const shifted = new Date(instant.getTime() + OFFSET_MS);
  return new Date(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    shifted.getUTCHours(),
    shifted.getUTCMinutes(),
    shifted.getUTCSeconds(),
    shifted.getUTCMilliseconds(),
  );
};

/** The instant at which a WALL DATE (local fields = PKT) occurs. */
export const instantFromWallDate = wall => {
  if (!(wall instanceof Date) || Number.isNaN(wall.getTime())) return null;
  const utcMs = Date.UTC(
    wall.getFullYear(),
    wall.getMonth(),
    wall.getDate(),
    wall.getHours(),
    wall.getMinutes(),
    wall.getSeconds(),
    wall.getMilliseconds(),
  );
  return new Date(utcMs - OFFSET_MS);
};

/**
 * Any value as a WALL DATE: a Date (already wall), a zone-less string (typed
 * PKT wall clock), or a zoned string/epoch (converted to PKT wall clock).
 */
export const toWallDate = value => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) return parseWallString(trimmed);
  }
  return wallDateFromInstant(value);
};

/** Current PKT wall clock as a WALL DATE. Use instead of new Date(). */
export const pktNowWall = () => wallDateFromInstant(new Date());

/** Today's PKT calendar date as "YYYY-MM-DD". */
export const pktTodayString = () => wallDateString(pktNowWall());

/** "YYYY-MM-DD" of a WALL DATE's local fields. */
export const wallDateString = wall =>
  `${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}`;

/** "HH:mm:ss" of a WALL DATE's local fields (no zone). */
export const wallTimeString = wall => `${pad(wall.getHours())}:${pad(wall.getMinutes())}:${pad(wall.getSeconds())}`;

/** "YYYY-MM-DDTHH:mm:ss" of a WALL DATE, with no zone, for API payloads. */
export const wallDateTimeString = wall => `${wallDateString(wall)}T${wallTimeString(wall)}`;

/** The PKT wall fields of an instant. Shared by the formatters. */
const pktParts = instant => {
  const wall = wallDateFromInstant(instant);
  if (!wall) return null;
  return {
    year: wall.getFullYear(),
    month: wall.getMonth(),
    day: wall.getDate(),
    hour: wall.getHours(),
    minute: wall.getMinutes(),
    second: wall.getSeconds(),
  };
};

const to12Hour = hour => {
  const suffix = hour < 12 ? 'AM' : 'PM';
  const value = hour % 12 === 0 ? 12 : hour % 12;
  return { value, suffix };
};

/** "27 Dec 2026, 5:15 PM" (PKT). '' for unusable input. */
export const formatPktDateTime = value => {
  const p = pktParts(value);
  if (!p) return '';
  const { value: hour, suffix } = to12Hour(p.hour);
  return `${p.day} ${MONTHS[p.month]} ${p.year}, ${hour}:${pad(p.minute)} ${suffix}`;
};

/** "5:15 PM" (PKT). */
export const formatPktTime = value => {
  const p = pktParts(value);
  if (!p) return '';
  const { value: hour, suffix } = to12Hour(p.hour);
  return `${hour}:${pad(p.minute)} ${suffix}`;
};

/** "27 Dec 2026" (PKT). */
export const formatPktDate = value => {
  const p = pktParts(value);
  if (!p) return '';
  return `${p.day} ${MONTHS[p.month]} ${p.year}`;
};

/** Formats a WALL DATE's clock as "5:15 PM" without any conversion. */
export const formatWallTime = wall => {
  if (!(wall instanceof Date) || Number.isNaN(wall.getTime())) return '';
  const { value: hour, suffix } = to12Hour(wall.getHours());
  return `${hour}:${pad(wall.getMinutes())} ${suffix}`;
};

/** Formats a WALL DATE's date as "27 Dec 2026" without any conversion. */
export const formatWallDate = wall => {
  if (!(wall instanceof Date) || Number.isNaN(wall.getTime())) return '';
  return `${wall.getDate()} ${MONTHS[wall.getMonth()]} ${wall.getFullYear()}`;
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
 * Computed from the server's deadline, not the phone's frame timing.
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

