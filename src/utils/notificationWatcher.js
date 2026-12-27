import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient } from './apiClient';
import { showGroupArrivalNotification } from './reminderScheduler';
import { isCurrentRoute, navigate } from '../navigation/navigationRef';
import {
  claimNotification,
  getCursor,
  seedCursor,
} from './notificationCursor';

const POLL_MS = 15000;

/**
 * Polls the existing notification inbox while the signed-in app is active.
 *
 * KEPT AS A FALLBACK. Firebase Cloud Messaging (services/push.js) now delivers
 * the same alerts out-of-app, but push is never guaranteed: the user may deny
 * the permission, the device may be offline, an OEM may throttle background
 * data. This poller makes sure an arrival alert still reaches the user whenever
 * the app is open.
 *
 * The two paths cannot double-alert: both claim each notification id through
 * utils/notificationCursor.js, which remembers the highest id already shown for
 * the signed-in user.
 */
export const startGroupArrivalNotificationWatcher = () => {
  let stopped = false;
  let inFlight = false;
  let timer = null;
  let userId = null;
  let subscription = null;

  const poll = async () => {
    if (stopped || inFlight || AppState.currentState !== 'active') return;
    inFlight = true;
    try {
      userId = userId || await AsyncStorage.getItem('userId');
      if (!userId) return;
      const response = await apiClient('/Notification/GetNotifications');
      const rows = Array.isArray(response) ? response : [];
      const events = rows
        .filter(row => ['GroupArrived', 'DemoGroupArrived'].includes(row?.type))
        .sort((a, b) => Number(a.id) - Number(b.id));

      // On a fresh install, seed the shared cursor to the latest existing
      // alert so old inbox entries do not pop up as if they just happened.
      // (Reads the same cursor the push handler writes, so an install that
      // already received a push does not replay its inbox here.)
      if ((await getCursor(userId)) === 0 && rows.length) {
        const highest = rows.reduce(
          (max, row) => Math.max(max, Number(row.id) || 0),
          0,
        );
        await seedCursor(userId, highest);
        return;
      }

      for (const row of events) {
        const id = Number(row.id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;

        // Already shown - either by an earlier poll or by an FCM push.
        if (!(await claimNotification(userId, id))) continue;
        const isDemo = row.type === 'DemoGroupArrived';
        const alert = {
          id,
          taskId: row.taskId,
          userId,
          taskTitle: row.taskTitle,
          isDemo,
          title: isDemo ? 'DEMO MODE: Group arrival' : 'All group members arrived',
          message: row.message,
        };
        let opened = false;
        const alreadyOpen = isCurrentRoute('GroupArrivalAlarmScreen', params =>
          String(params?.taskId) === String(alert.taskId),
        );
        opened = alreadyOpen || navigate('GroupArrivalAlarmScreen', alert);
        if (!opened) showGroupArrivalNotification(alert);
      }
    } catch (_) {
      // Keep the existing inbox and retry on the next foreground poll.
    } finally {
      inFlight = false;
    }
  };

  poll();
  timer = setInterval(poll, POLL_MS);
  subscription = AppState.addEventListener('change', state => {
    if (state === 'active') poll();
  });

  return () => {
    stopped = true;
    if (timer) clearInterval(timer);
    subscription?.remove?.();
  };
};