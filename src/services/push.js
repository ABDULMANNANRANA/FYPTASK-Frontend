import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import PushNotification from 'react-native-push-notification';

import { apiClient } from '../utils/apiClient';
import { BASE_URL } from '../config/api';
import { navigate } from '../navigation/navigationRef';
import { claimNotification } from '../utils/notificationCursor';

/**
 * ============================================================
 * FIREBASE CLOUD MESSAGING — client
 * ============================================================
 *
 * The backend now pushes every Notification row it writes (see
 * Services/Push/PushNotificationService.cs on the API). This file receives
 * those messages and shows them through the notification path the app already
 * had.
 *
 * WHY THE OPTIONAL REQUIRE
 *   @react-native-firebase needs google-services.json to be present at build
 *   time. The app has to keep working (and building) before Firebase is
 *   configured, so the native module is loaded defensively: with no module,
 *   [isPushAvailable] is false, nothing is registered, and the existing
 *   15-second polling watcher keeps delivering every alert exactly as it does
 *   today. No feature depends on push being present.
 *
 * MESSAGES ARE DATA-ONLY
 *   The server sends data payloads, not `notification` payloads. A notification
 *   payload would be displayed by the OS and would never reach JavaScript while
 *   the app is backgrounded, so it could not be deduplicated against the poller
 *   or routed to the right screen. Data payloads reach onMessage /
 *   setBackgroundMessageHandler, and this file builds the local notification.
 *
 * DEDUPLICATION
 *   Every payload carries notificationId. Both this file and
 *   utils/notificationWatcher.js claim the id through
 *   utils/notificationCursor.js, so each notification alerts exactly once no
 *   matter which path delivers it.
 *
 * PAYLOAD CONTRACT (produced by PushNotificationService.BuildPayload)
 *   notificationId, type, title, body, sentAtUtc, taskId?, taskTitle?,
 *   attendanceSessionId?
 * ============================================================
 */

const CHANNEL_ID = 'task-reminders';
const CHANNEL_NAME = 'Task reminders';

let messagingModule = null;
let messagingWarned = false;

/** Lazy, safe access to @react-native-firebase/messaging. */
const getMessaging = () => {
  if (messagingModule) return messagingModule;

  try {
    // eslint-disable-next-line global-require, import/no-unresolved
    const firebaseMessaging = require('@react-native-firebase/messaging');
    messagingModule = firebaseMessaging?.default ?? firebaseMessaging;

    return messagingModule;
  } catch (error) {
    if (!messagingWarned) {
      messagingWarned = true;
      // Expected until google-services.json is added — see docs/PUSH_SETUP.md.
      console.log(
        'FCM not installed in this build; in-app polling remains active.',
      );
    }

    return null;
  }
};

/** True when the native Firebase messaging module is usable. */
export const isPushAvailable = () => !!getMessaging();

const ensureChannel = () => {
  try {
    PushNotification.createChannel(
      {
        channelId: CHANNEL_ID,
        channelName: CHANNEL_NAME,
        channelDescription:
          'Task assignments, group arrivals, attendance and reminders.',
        importance: 4,
        vibrate: true,
      },
      () => {},
    );
  } catch (error) {
    // Channel creation is best-effort; localNotification still shows.
  }
};

// ---------------------------------------------------------------- payload

const dataOf = message => message?.data ?? {};

const toInt = (value, fallback = null) => {
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : fallback;
};

/**
 * Builds the shape the existing alarm screens and the notification list expect.
 */
const toAlert = data => ({
  id: toInt(data.notificationId, 0),
  notificationId: toInt(data.notificationId, 0),
  type: data.type || '',
  taskId: toInt(data.taskId, null),
  attendanceSessionId: toInt(data.attendanceSessionId, null),
  taskTitle: data.taskTitle || '',
  title: data.title || 'TodoSmartAlerts',
  message: data.body || '',
  sentAtUtc: data.sentAtUtc || null,
  isDemo: data.type === 'DemoGroupArrived',
});

/**
 * Shows the banner while the app is in the foreground.
 *
 * Tapping it routes through [handleNotificationOpen], which is also used when
 * the app is opened from the background or from a cold start.
 */
const displayForeground = alert => {
  ensureChannel();

  PushNotification.localNotification({
    channelId: CHANNEL_ID,
    id: alert.notificationId ? String(alert.notificationId) : undefined,
    title: alert.title,
    message: alert.message,
    userInfo: {
      notificationId: alert.notificationId,
      type: alert.type,
      taskId: alert.taskId,
      attendanceSessionId: alert.attendanceSessionId,
      taskTitle: alert.taskTitle,
    },
    playSound: true,
    soundName: 'default',
    importance: 'high',
    priority: 'high',
    vibrate: true,
    autoCancel: true,
  });
};

/**
 * Navigates to the screen that owns this notification type. Only routes that
 * already exist are used, and anything unknown falls back to the inbox — so a
 * new server-side notification type can never dead-end the user.
 */
export const handleNotificationOpen = data => {
  if (!data) return false;

  const alert = toAlert(data);

  switch (String(alert.type)) {
    case 'TaskAssignmentOffer':
      // The screen finds its own pending request; no params needed.
      return navigate('AssignmentRequestScreen');

    case 'GroupArrived':
    case 'DemoGroupArrived':
      return navigate('GroupArrivalAlarmScreen', {
        id: alert.notificationId,
        taskId: alert.taskId,
        taskTitle: alert.taskTitle,
        title: alert.title,
        message: alert.message,
        isDemo: alert.isDemo,
      });

    case 'AttendanceCreated':
    case 'AttendanceStartingSoon':
      return navigate('AttendanceDashboard');

    case 'GeofenceArrival':
      return navigate('LocationReminderAlarmScreen', {
        id: alert.notificationId,
        taskId: alert.taskId,
        taskTitle: alert.taskTitle,
      });

    default:
      return navigate('NotificationScreen');
  }
};

// ---------------------------------------------------------------- foreground

const onForegroundMessage = async message => {
  const data = dataOf(message);
  const userId = await AsyncStorage.getItem('userId');

  if (!userId) return;

  // Another path (or a previous delivery) may already have shown this one.
  if (!(await claimNotification(userId, data.notificationId))) return;

  displayForeground(toAlert(data));
};

// ---------------------------------------------------------------- background

/**
 * Registered from index.js so it is active even when the app is closed or the
 * JS bundle has been torn down by the OS.
 */
export const registerBackgroundHandler = () => {
  const messaging = getMessaging();
  if (!messaging) return false;

  try {
    ensureChannel();

    messaging().setBackgroundMessageHandler(async remoteMessage => {
      const data = dataOf(remoteMessage);
      const userId = await AsyncStorage.getItem('userId');

      if (!userId) return;

      if (!(await claimNotification(userId, data.notificationId))) return;

      // The OS will not run UI code here; show a normal local notification so
      // the user sees the same banner as a foreground message.
      displayForeground(toAlert(data));
    });

    return true;
  } catch (error) {
    console.log('FCM background handler registration failed:', error?.message);
    return false;
  }
};

// ---------------------------------------------------------------- lifecycle

let started = false;
let unsubscribers = [];

/**
 * Requests permission, registers the device token with the API and wires the
 * foreground / opened-from handlers.
 *
 * Safe to call repeatedly: the work happens once per app session.
 */
export const startPushNotifications = async ({ userId } = {}) => {
  const messaging = getMessaging();

  if (!messaging) return { enabled: false, reason: 'not_installed' };
  if (started) return { enabled: true, reason: 'already_started' };

  started = true;

  try {
    if (Platform.OS === 'ios') {
      await messaging().requestPermission();
    }

    const authorised = await messaging().hasPermission();

    if (!authorised) {
      started = false;
      return { enabled: false, reason: 'permission_denied' };
    }

    const token = await messaging().getToken();

    if (!token) {
      started = false;
      return { enabled: false, reason: 'no_token' };
    }

    const registration = await registerTokenWithApi(token);

    // A notification tapped while the app was in the background.
    unsubscribers.push(
      messaging().onNotificationOpenedApp(remoteMessage => {
        handleNotificationOpen(dataOf(remoteMessage));
      }),
    );

    // A notification tapped while the app was closed (cold start).
    messaging()
      .getInitialNotification()
      .then(remoteMessage => {
        if (remoteMessage) handleNotificationOpen(dataOf(remoteMessage));
      })
      .catch(() => {});

    unsubscribers.push(
      messaging().onMessage(onForegroundMessage),
    );

    // FCM rotates tokens (restore, reinstall, data clear). Without this the
    // user silently stops receiving push.
    unsubscribers.push(
      messaging().onTokenRefresh(async nextToken => {
        await registerTokenWithApi(nextToken);
      }),
    );

    return { enabled: true, token, registration };
  } catch (error) {
    started = false;
    return { enabled: false, reason: 'error', message: error?.message };
  }
};

export const stopPushNotifications = async () => {
  const messaging = getMessaging();

  started = false;

  unsubscribers.forEach(unsubscribe => {
    try {
      unsubscribe?.();
    } catch (error) {
      // Already removed.
    }
  });

  unsubscribers = [];

  if (!messaging) return;

  try {
    const token = await messaging().getToken();

    if (token) {
      // Tell the API to stop sending to this device BEFORE deleting locally,
      // otherwise the row stays active until FCM reports it dead.
      await apiClient('/Push/devices', {
        method: 'DELETE',
        body: JSON.stringify({ token }),
      });
    }

    await messaging().deleteToken();
  } catch (error) {
    // Best effort; a stale token is pruned server-side on the first failure.
  }
};

const registerTokenWithApi = async token => {
  try {
    const response = await apiClient('/Push/devices', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: Platform.OS,
        appVersion: undefined,
      }),
    });

    return response;
  } catch (error) {
    // The token stays valid locally and is re-sent on the next launch.
    console.log('Could not register the push token:', error?.message);
    return null;
  }
};

/**
 * Lets the UI state plainly whether out-of-app alerts are actually working.
 * GET /api/Push/status reports whether the SERVER has Firebase configured; this
 * combines that with the client side so Settings can show one honest line.
 */
export const getPushDiagnostics = async () => {
  const available = isPushAvailable();
  let serverConfigured = null;

  try {
    const response = await fetch(`${BASE_URL}/Push/status`, {
      headers: { Accept: 'application/json' },
    });

    if (response.ok) {
      const body = await response.json();
      serverConfigured = !!body?.data?.configured;
    }
  } catch (error) {
    serverConfigured = null;
  }

  return {
    clientAvailable: available,
    serverConfigured,
    appState: AppState.currentState,
    active: available && serverConfigured === true,
  };
};