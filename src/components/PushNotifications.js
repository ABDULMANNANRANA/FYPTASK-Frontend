import { useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { subscribeSession } from '../utils/session';
import { resetCursor } from '../utils/notificationCursor';
import {
  isPushAvailable,
  startPushNotifications,
  stopPushNotifications,
} from '../services/push';

// ============================================================
// PUSH NOTIFICATIONS (headless)
// ------------------------------------------------------------
// Starts FCM registration for the signed-in user and tears it down on logout.
// Renders nothing - it is mounted next to GeofenceWatcher in App.tsx.
//
// It deliberately does nothing when @react-native-firebase/messaging is not
// installed (the project before Firebase is configured): the existing
// 15-second polling watcher in utils/notificationWatcher.js keeps delivering
// every alert, so no functionality depends on this component.
// ============================================================
const PushNotifications = () => {
  const activeUserId = useRef(null);

  useEffect(() => {
    let cancelled = false;

    const activate = async userId => {
      if (!userId || cancelled || activeUserId.current === userId) return;

      activeUserId.current = userId;

      // The device token is per install, not per account, but the SERVER row
      // must belong to the account currently signed in, so registration is
      // (re)done on every session.
      await startPushNotifications({ userId });
    };

    const deactivate = async () => {
      const previousUserId = activeUserId.current;

      activeUserId.current = null;

      if (!previousUserId) return;

      // Do not let the next account inherit this account's "last shown" id.
      await resetCursor(previousUserId);
      await stopPushNotifications();
    };

    if (!isPushAvailable()) {
      // Nothing to set up; polling covers delivery.
      return () => {};
    }

    AsyncStorage.getItem('userId')
      .then(userId => {
        if (userId) activate(userId);
      })
      .catch(() => {});

    const unsubscribe = subscribeSession(session => {
      if (session?.userId) {
        activate(String(session.userId));
      } else {
        deactivate();
      }
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  return null;
};

export default PushNotifications;