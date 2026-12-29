import { parseInstant } from '../utils/appTime';
import { apiClient } from '../utils/apiClient';

// ============================================================
// NEAREST-MEMBER TASK ASSIGNMENT — frontend API service (Feature 8)
// One place for every /Task assignment endpoint plus small
// formatting helpers shared by the request screen, the dashboard
// banner and the dev simulation panel.
// ============================================================

export const ASSIGNMENT_NOTIFICATION_TYPES = {
  offer: 'TaskAssignmentOffer',
  exhausted: 'TaskAssignmentExhausted',
};

export const fetchMyAssignmentRequests = (activeOnly = false) =>
  apiClient(
    `/Task/assignment-requests${activeOnly ? '?activeOnly=true' : ''}`,
  );

export const fetchAssignmentStatus = taskId =>
  apiClient(`/Task/${encodeURIComponent(taskId)}/assignment-status`);

export const startNearestAssignment = (
  taskId,
  { responseTimeoutMinutes, retryDeclined } = {},
) => {
  const body = {};
  if (Number.isFinite(Number(responseTimeoutMinutes)) && Number(responseTimeoutMinutes) > 0) {
    body.responseTimeoutMinutes = Number(responseTimeoutMinutes);
  }
  if (retryDeclined != null) body.retryDeclined = Boolean(retryDeclined);
  return apiClient(`/Task/${encodeURIComponent(taskId)}/assign-nearest`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export const restartNearestAssignment = (
  taskId,
  { responseTimeoutMinutes, retryDeclined } = {},
) => {
  const body = {};
  if (Number.isFinite(Number(responseTimeoutMinutes)) && Number(responseTimeoutMinutes) > 0) {
    body.responseTimeoutMinutes = Number(responseTimeoutMinutes);
  }
  if (retryDeclined != null) body.retryDeclined = Boolean(retryDeclined);
  return apiClient(`/Task/${encodeURIComponent(taskId)}/restart-assignment`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export const acceptAssignmentRequest = requestId =>
  apiClient(
    `/Task/assignment-requests/${encodeURIComponent(requestId)}/accept`,
    { method: 'POST' },
  );

export const declineAssignmentRequest = requestId =>
  apiClient(
    `/Task/assignment-requests/${encodeURIComponent(requestId)}/decline`,
    { method: 'POST' },
  );

/** "500 m" / "1.2 km" — mirrors the backend's FormatDistance. */
export const formatAssignmentDistance = meters => {
  const value = Number(meters);
  if (!Number.isFinite(value)) return '';
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1).replace(/\.0$/, '')} km`;
  return `${Math.round(value)} m`;
};

/** Seconds left before the persisted server deadline (backend is the authority). */
export const secondsUntilDeadline = deadline => {
  if (!deadline) return 0;
  const at = parseInstant(deadline)?.getTime() ?? NaN;
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, Math.round((at - Date.now()) / 1000));
};

export const formatCountdown = totalSeconds => {
  const seconds = Math.max(0, Number(totalSeconds) || 0);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
};

const pickArray = response =>
  Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : [];

/**
 * The caller's own pending offer (or a specific requestId), normalised.
 * Returns null when there is nothing pending for this user.
 */
export const normaliseRequest = row =>
  row
    ? {
        requestId: Number(row.requestId ?? row.RequestId),
        taskId: Number(row.taskId ?? row.TaskId),
        taskTitle: row.taskTitle ?? row.TaskTitle ?? 'Group task',
        description: row.description ?? row.Description ?? '',
        groupId: row.groupId ?? row.GroupId,
        groupName: row.groupName ?? row.GroupName ?? '',
        destinationName: row.destinationName ?? row.DestinationName ?? '',
        latitude: row.latitude ?? row.Latitude,
        longitude: row.longitude ?? row.Longitude,
        distanceInMeters: row.distanceInMeters ?? row.DistanceInMeters,
        isSimulatedLocation: row.isSimulatedLocation === true,
        sequenceNumber: Number(row.sequenceNumber ?? row.SequenceNumber ?? 1),
        requestStatus: row.requestStatus ?? row.RequestStatus,
        processStatus: row.processStatus ?? row.ProcessStatus,
        offeredAt: row.offeredAt ?? row.OfferedAt,
        responseDeadline: row.responseDeadline ?? row.ResponseDeadline,
        respondedAt: row.respondedAt ?? row.RespondedAt,
      }
    : null;

export const findMyPendingRequest = async requestId => {
  const response = await fetchMyAssignmentRequests(true);
  const rows = pickArray(response);
  const pending = rows
    .map(normaliseRequest)
    .filter(row => row && row.requestStatus === 'Pending' && row.processStatus === 'Pending');
  if (requestId != null && Number.isFinite(Number(requestId))) {
    return pending.find(row => row.requestId === Number(requestId)) || null;
  }
  return pending
    .sort((a, b) => (parseInstant(b.offeredAt)?.getTime() ?? 0) - (parseInstant(a.offeredAt)?.getTime() ?? 0))[0] || null;
};