import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import PushNotification from 'react-native-push-notification';
import { apiClient } from './apiClient';
import { isCurrentRoute, navigate } from '../navigation/navigationRef';

const POLL_MS = 15000;
const CHANNEL_ID = 'task-reminders'; // high-importance channel created by reminderScheduler

/**
 * ============================================================
 * ASSIGNMENT REQUEST WATCHER (Feature 8)
 * ------------------------------------------------------------
 * Foreground poller for the logged-in member's PENDING assignment
 * offers (GET /Task/assignment-requests?activeOnly=true). When a
 * new offer appears:
 *   - app in foreground -> opens AssignmentRequestScreen (a modal)
 *     showing the task, destination, distance and live countdown
 *     with Accept / Decline;
 *   - if that screen is not available -> a local notification with
 *     kind "task-assignment" (tapping it opens the same screen —
 *     the tap branch lives in utils/reminderScheduler).
 *
 * Mirrors utils/notificationWatcher (15s, foreground-only, per-user
 * AsyncStorage cursor so old offers never replay after reinstall).
 * The BACKEND still owns every deadline — this watcher only tells
 * the UI about offers; timeouts advance without any phone online.
 * ============================================================
 */
export const startAssignmentRequestWatcher = () => {
  let stopped = false;
  let inFlight = false;
  let timer = null;
  let lastId = null;
  // Tray notifications this session announced for offers still pending.
  // When an offer leaves Pending (declined/timed out server-side), its
  // tray alert is cancelled — a member who missed the task must not keep
  // seeing its notification.
  const announcedIds = new Set();
  let userId = null;
  let subscription = null;
  let storageKey = null;

  const poll = async () => {
    if (stopped || inFlight || AppState.currentState !== 'active') return;
    inFlight = true;
    try {
      userId = userId || (await AsyncStorage.getItem('userId'));
      if (!userId) return;
      storageKey =
        storageKey || `@assignment_request_cursor:${userId}`;
      if (lastId === null) {
        const saved = await AsyncStorage.getItem(storageKey);
        lastId = saved == null ? 0 : Number(saved) || 0;
      }

      const response = await apiClient(
        '/Task/assignment-requests?activeOnly=true',
      );
      const rows = Array.isArray(response) ? response : response?.data || [];
      const pending = rows
        .filter(row => row?.requestStatus === 'Pending')
        .sort((a, b) => Number(a.requestId) - Number(b.requestId));

      // Retract tray alerts for offers that are no longer pending —
      // declined, timed out or cancelled (server removed the DB row;
      // the on-device tray entry is cancelled here on the next poll).
      const stillPending = new Set(
        pending.map(row => Number(row.requestId)),
      );
      announcedIds.forEach(announcedId => {
        if (!stillPending.has(announcedId)) {
          try {
            PushNotification.cancelLocalNotifications({ id: announcedId });
          } catch (_) {
            /* cancel best-effort only */
          }
          announcedIds.delete(announcedId);
        }
      });

      // Fresh install: seed the cursor so pre-existing offers do not
      // pop up as if they had just arrived.
      if (lastId === 0 && pending.length) {
        lastId = Math.max(...pending.map(row => Number(row.requestId) || 0));
        await AsyncStorage.setItem(storageKey, String(lastId));
        return;
      }

      for (const row of pending) {
        const id = Number(row.requestId);
        if (!Number.isSafeInteger(id) || id <= lastId) continue;
        lastId = id;
        const alreadyOpen = isCurrentRoute(
          'AssignmentRequestScreen',
          params => String(params?.requestId) === String(id),
        );
        if (alreadyOpen) continue;
        const opened = navigate('AssignmentRequestScreen', { requestId: id });
        if (!opened) {
          PushNotification.localNotification({
            id, // numeric id so it can be cancelled when the offer is missed
            channelId: CHANNEL_ID,
            title: 'New Task Assignment Request',
            message:
              row.taskTitle
                ? `"${row.taskTitle}" was offered to you — respond before the deadline.`
                : 'A group task has been offered to you because you are the nearest available member to its destination.',
            playSound: true,
            soundName: 'default',
            userInfo: {
              kind: 'task-assignment',
              requestId: id,
              taskId: row.taskId,
              userId: String(userId),
            },
          });
          announcedIds.add(id);
        }
      }

      if (storageKey && lastId !== null) {
        await AsyncStorage.setItem(storageKey, String(lastId));
      }
    } catch (_) {
      // Keep the cursor and retry on the next foreground poll —
      // offline periods are normal (spec §12.12).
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
