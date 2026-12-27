import { NativeModules, Platform } from 'react-native';

/**
 * ============================================================
 * BACKGROUND LOCATION (Android foreground service)
 * ============================================================
 *
 * Thin, defensive wrapper around the native module in
 * android/app/src/main/java/com/todolistapp/location/.
 *
 * IMPORTANT: this does NOT replace src/services/location.js.
 *   * location.js keeps owning everything foreground: the map picker,
 *     geofence alerts, one-shot fixes and the throttled upload while the app
 *     is open.
 *   * this module only adds the "keep my position fresh while the app is
 *     closed" capability that the OS will not allow from JavaScript.
 *
 * Both paths post to the SAME endpoint (POST /api/User/location) with the SAME
 * body, and the server still stamps LastLocationUpdatedAt itself. Nothing about
 * distance calculation, eligibility, offer order or timeouts changes.
 *
 * Every function degrades to a no-op on iOS or when the native module is
 * missing (e.g. an older build), so the app behaves exactly as it did before
 * on any platform where the service is unavailable.
 * ============================================================
 */

const native = NativeModules?.BackgroundLocation ?? null;

/** True when the native foreground service is present in this build. */
export const isBackgroundLocationSupported = () =>
  Platform.OS === 'android' && !!native;

export const STATUS = {
  IDLE: 'idle',
  STARTING: 'starting',
  RUNNING: 'running',
  STOPPED: 'stopped',
  ERROR: 'error',
  PERMISSION_MISSING: 'permissionMissing',
  BACKGROUND_PERMISSION_MISSING: 'backgroundPermissionMissing',
};

// Defaults mirror the foreground client (UPLOAD_MIN_DISTANCE_METERS = 100 m).
// The heart-beat is what keeps the backend's 5-minute freshness rule satisfied
// while the phone is standing still — see the comment block in
// LocationTrackingService.kt for the battery cost of this choice.
export const DEFAULT_BACKGROUND_CONFIG = {
  distanceMeters: 100,
  movingIntervalMs: 60 * 1000,
  heartbeatIntervalMs: 3 * 60 * 1000,
};

/** Never throws: a missing module reads as "no permissions / not running". */
export const getPermissionStatus = async () => {
  if (!native?.getPermissionStatus) {
    return {
      foreground: false,
      background: false,
      permanentlyDenied: false,
      backgroundRequiresSettings: false,
      status: STATUS.IDLE,
      error: null,
    };
  }

  try {
    return await native.getPermissionStatus();
  } catch (error) {
    return {
      foreground: false,
      background: false,
      permanentlyDenied: false,
      backgroundRequiresSettings: false,
      status: STATUS.ERROR,
      error: error?.message || 'Could not read the location permission state.',
    };
  }
};

/**
 * Asks Android for "Allow all the time" location access.
 *
 * Android 11+ ignores a runtime dialog for ACCESS_BACKGROUND_LOCATION: the only
 * correct route is the app's settings page. The caller must re-check the status
 * when the app returns to the foreground (see LocationContext), because the
 * user may have changed their mind in either direction.
 */
export const requestBackgroundPermission = async () => {
  if (!native?.requestBackgroundPermission) {
    return getPermissionStatus();
  }

  try {
    await native.requestBackgroundPermission();
  } catch (error) {
    // Fall through to a status read so the caller gets a consistent shape.
  }

  return getPermissionStatus();
};

export const openAppSettings = () => {
  try {
    native?.openAppSettings?.();
  } catch (error) {
    // Nothing further we can do.
  }
};

/**
 * Starts the foreground service.
 * @param {{ baseUrl: string, token: string, distanceMeters?: number,
 *           movingIntervalMs?: number, heartbeatIntervalMs?: number }} config
 */
export const startBackgroundTracking = async config => {
  if (!native?.start) {
    return { started: false, reason: 'unsupported' };
  }

  const payload = {
    ...DEFAULT_BACKGROUND_CONFIG,
    ...config,
  };

  try {
    const status = await native.start(payload);
    return { started: true, status };
  } catch (error) {
    // The native side rejects with a stable code so the UI can explain WHY
    // tracking is not running instead of silently doing nothing.
    return {
      started: false,
      reason: error?.code || 'start_failed',
      message: error?.message || 'Could not start background location.',
    };
  }
};

export const stopBackgroundTracking = async () => {
  try {
    await native?.stop?.();
  } catch (error) {
    // Already stopped.
  }
};

export const getTrackingStatus = async () => {
  if (!native?.getStatus) return { status: STATUS.IDLE, error: null };

  try {
    return await native.getStatus();
  } catch (error) {
    return { status: STATUS.ERROR, error: error?.message || 'Unknown error.' };
  }
};

/** Keeps a running service authorised after the JWT is refreshed. */
export const updateSessionToken = async token => {
  try {
    await native?.updateSession?.(token);
  } catch (error) {
    // The service will stop on its own at the next 401.
  }
};

/** Subscribes to native status events. Returns an unsubscribe function. */
export const subscribeToTrackingStatus = handler => {
  if (!native) return () => {};

  const { DeviceEventEmitter } = require('react-native');
  const subscription = DeviceEventEmitter.addListener(
    'backgroundLocationStatus',
    handler,
  );

  return () => subscription?.remove?.();
};