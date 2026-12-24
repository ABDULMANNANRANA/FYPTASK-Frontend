import { apiClient } from '../utils/apiClient';
import { haversineMeters, formatDistance } from './location';

/**
 * Group Location-Based Attendance — API client + shared helpers.
 * ---------------------------------------------------------------
 * Backend: Controllers/AttendanceController.cs  (api/Attendance)
 *
 *   POST   /sessions                                   create (group admin/creator)
 *   PUT    /sessions/{id}                              update (locked after start)
 *   POST   /sessions/{id}/cancel                       cancel
 *   GET    /group/{groupId}/sessions                   list for a group
 *   GET    /sessions/{id}                              detail + my record
 *   GET    /sessions/{id}/dashboard                    counts + member records (admin)
 *   GET    /sessions/{id}/members/{userId}             one member record (admin)
 *   POST   /sessions/{id}/evaluate-location            distance preview (no writes)
 *   POST   /sessions/{id}/check-in                     GPS check-in (server decides)
 *   POST   /sessions/{id}/check-out                    manual check-out
 *   POST   /sessions/{id}/location-update              live fix while checked in (auto check-out)
 *   POST   /sessions/{id}/records/{userId}/resolve     admin resolves Incomplete
 *   GET    /group/{groupId}/summary                    per-member percentages
 *   GET    /group/{groupId}/members/{userId}/summary   one member's percentage
 *   GET    /history                                    filtered records
 *   GET    /config                                     { demoGpsAllowed, ... }
 *
 * GPS RULE mirrors services/groupArrival.js: the app sends coordinates
 * only. It never sends a distance, a status or a time — the server
 * recomputes Haversine distance, checks the radius and the session
 * window, and stamps its own receive time. The local distance shown
 * in the UI is a preview for instant feedback, nothing more.
 *
 * DEMO GPS: positions generated here are clearly synthetic (offset
 * from the destination by a computed amount, labelled DEMO MODE in
 * the UI) and are sent with mode:"Demo". The server only accepts
 * them when Attendance:AllowDemoGps is enabled (development/demo
 * configuration) and then runs the identical distance validation,
 * flagging the record IsDemoAttendance. Real device GPS is never
 * modified by the demo.
 */

export const ATTENDANCE_RADII = [100, 200, 300, 500];
export const AUTO_CHECKOUT_OUTSIDE_READINGS = 3;

// ------------------------------------------------------------------
// API calls
// ------------------------------------------------------------------

const base = '/Attendance';

export const getAttendanceConfig = () => apiClient(`${base}/config`);

export const createAttendanceSession = payload =>
  apiClient(`${base}/sessions`, { method: 'POST', body: JSON.stringify(payload) });

export const updateAttendanceSession = (sessionId, payload) =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const cancelAttendanceSession = sessionId =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}/cancel`, { method: 'POST' });

export const getGroupAttendanceSessions = groupId =>
  apiClient(`${base}/group/${encodeURIComponent(groupId)}/sessions`);

export const getAttendanceSession = sessionId =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}`);

export const getAttendanceDashboard = sessionId =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}/dashboard`);

export const getAttendanceMemberRecord = (sessionId, userId) =>
  apiClient(
    `${base}/sessions/${encodeURIComponent(sessionId)}/members/${encodeURIComponent(userId)}`,
  );

export const getGroupAttendanceSummary = groupId =>
  apiClient(`${base}/group/${encodeURIComponent(groupId)}/summary`);

export const getMemberAttendanceSummary = (groupId, userId) =>
  apiClient(
    `${base}/group/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/summary`,
  );

export const resolveAttendanceRecord = (sessionId, userId, checkOutAtUtc = null) =>
  apiClient(
    `${base}/sessions/${encodeURIComponent(sessionId)}/records/${encodeURIComponent(userId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify(checkOutAtUtc ? { checkOutAtUtc } : {}),
    },
  );

export const getAttendanceHistory = ({ groupId, userId, status, dateFrom, dateTo } = {}) => {
  const params = [];
  if (groupId != null) params.push(`groupId=${encodeURIComponent(groupId)}`);
  if (userId != null) params.push(`userId=${encodeURIComponent(userId)}`);
  if (status) params.push(`status=${encodeURIComponent(status)}`);
  if (dateFrom) params.push(`dateFrom=${encodeURIComponent(dateFrom)}`);
  if (dateTo) params.push(`dateTo=${encodeURIComponent(dateTo)}`);
  return apiClient(`${base}/history${params.length ? `?${params.join('&')}` : ''}`);
};

// ------------------------------------------------------------------
// Positions (real + demo share ONE payload shape and ONE workflow)
// ------------------------------------------------------------------

/** Turns anything GPS-like into the API's position body. Mode: 'Real' | 'Demo'. */
export const toPositionPayload = (fix, mode = 'Real') => ({
  latitude: Number(fix?.latitude),
  longitude: Number(fix?.longitude),
  accuracyMeters:
    typeof fix?.accuracy === 'number' && Number.isFinite(fix.accuracy) ? fix.accuracy : null,
  mode,
});

export const evaluateAttendanceLocation = (sessionId, fix, mode = 'Real') =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}/evaluate-location`, {
    method: 'POST',
    body: JSON.stringify(toPositionPayload(fix, mode)),
  });

export const checkInAttendance = (sessionId, fix, mode = 'Real') =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}/check-in`, {
    method: 'POST',
    body: JSON.stringify(toPositionPayload(fix, mode)),
  });

/** Manual check-out. Omit fix for a position-less manual check-out (no GPS available). */
export const checkOutAttendance = (sessionId, fix = null, mode = 'Real') =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}/check-out`, {
    method: 'POST',
    body: JSON.stringify(fix ? toPositionPayload(fix, mode) : {}),
  });

export const postAttendanceLocationUpdate = (sessionId, fix, mode = 'Real') =>
  apiClient(`${base}/sessions/${encodeURIComponent(sessionId)}/location-update`, {
    method: 'POST',
    body: JSON.stringify(toPositionPayload(fix, mode)),
  });

// ------------------------------------------------------------------
// Demo GPS geometry (pure maths — the same offset approach the
// existing LocationDemoTripScreen uses: latitude degrees ≈ metres/111320)
// ------------------------------------------------------------------

/** Moves a point by distanceMeters on bearingDegrees (0 = north). */
export const offsetCoordinate = (latitude, longitude, distanceMeters, bearingDegrees = 0) => {
  const bearing = (Number(bearingDegrees) * Math.PI) / 180;
  const north = Math.cos(bearing) * distanceMeters;
  const east = Math.sin(bearing) * distanceMeters;
  const latRad = (Number(latitude) * Math.PI) / 180;
  return {
    latitude: Number(latitude) + north / 111320,
    longitude:
      Number(longitude) + east / (111320 * Math.max(0.2, Math.cos(latRad))),
  };
};

/** A simulated position comfortably INSIDE the fence (~25% of the radius out). */
export const demoInsidePosition = session => {
  const radius = Number(session?.radiusMeters) || 200;
  return offsetCoordinate(
    Number(session.latitude),
    Number(session.longitude),
    Math.max(30, radius * 0.25),
    40,
  );
};

/** A simulated position clearly OUTSIDE the fence (≥2.5× radius, at least 500 m). */
export const demoOutsidePosition = session => {
  const radius = Number(session?.radiusMeters) || 200;
  return offsetCoordinate(
    Number(session.latitude),
    Number(session.longitude),
    Math.max(500, radius * 2.5),
    320,
  );
};

/** Local preview distance (display only — the server always recomputes). */
export const localDistanceToSession = (fix, session) => {
  if (!fix || !session) return null;
  const distance = haversineMeters(
    Number(fix.latitude),
    Number(fix.longitude),
    Number(session.latitude),
    Number(session.longitude),
  );
  return Number.isFinite(distance) ? distance : null;
};

export { formatDistance };

// ------------------------------------------------------------------
// Display helpers (statuses come from the server — never derived here)
// ------------------------------------------------------------------

export const STATUS_META = {
  Present: { label: 'Present', fg: '#047857', bg: '#DCFCE7' },
  Late: { label: 'Late', fg: '#B45309', bg: '#FEF3C7' },
  'Left Early': { label: 'Left Early', fg: '#C2410C', bg: '#FFEDD5' },
  Absent: { label: 'Absent', fg: '#64748B', bg: '#F1F5F9' },
  Incomplete: { label: 'Incomplete', fg: '#6D28D9', bg: '#EDE9FE' },
  Scheduled: { label: 'Scheduled', fg: '#1D4ED8', bg: '#DBEAFE' },
  CheckedIn: { label: 'Checked In', fg: '#0369A1', bg: '#E0F2FE' },
};

export const statusMeta = status => STATUS_META[status] || STATUS_META.Scheduled;

/** "2h", "1h 40m", "45m", "—" for null. */
export const formatDurationMinutes = minutes => {
  if (minutes == null || !Number.isFinite(Number(minutes))) return '—';
  const total = Math.max(0, Math.round(Number(minutes)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
};

/** Server timestamps are UTC ISO strings; display them as local clock time. */
/**
 * Attendance API timestamps are UTC instants. They may arrive without a
 * timezone designator (SQL Server datetime2 loses DateTimeKind), and
 * `new Date('2026-12-24T06:44:00')` would wrongly parse that as LOCAL
 * time — showing 6:44 AM instead of 11:44 AM in Pakistan (UTC+5).
 * Treat naive ISO date-times from this API as UTC.
 */
export const parseAttendanceUtc = value => {
  if (value instanceof Date) return value;
  if (typeof value !== 'string') return new Date(value);
  const trimmed = value.trim();
  const hasTimezone = /(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const isDateTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed);
  return new Date(hasTimezone || !isDateTime ? trimmed : `${trimmed.replace(' ', 'T')}Z`);
};

export const formatClockTime = value => {
  if (!value) return '—';
  const date = parseAttendanceUtc(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(11, 16);
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const suffix = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 === 0 ? 12 : hours % 12;
  return `${hours}:${minutes} ${suffix}`;
};

/** Session wall-clock "HH:mm:ss" (already local — shown verbatim, like task due times). */
export const formatWallTime = value => {
  if (!value) return '—';
  const parts = String(value).split(':');
  if (parts.length < 2) return String(value);
  let hours = Number(parts[0]);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 === 0 ? 12 : hours % 12;
  return `${hours}:${String(parts[1]).padStart(2, '0')} ${suffix}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-25" -> "25 Dec 2026" (wall-clock date, no TZ conversion). */
export const formatAttendanceDate = value => {
  if (!value) return '—';
  const parts = String(value).split('-');
  if (parts.length !== 3) return String(value);
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
};

/** Elapsed time while checked in: session minutes -> "1h 23m" ticking helper. */
export const elapsedMinutesSince = isoValue => {
  if (!isoValue) return 0;
  const start = parseAttendanceUtc(isoValue).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.round((Date.now() - start) / 60000));
};
