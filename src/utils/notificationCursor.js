import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * ============================================================
 * NOTIFICATION CURSOR — one "highest id the user has been shown"
 * ============================================================
 *
 * FCM push and the existing 15-second polling watcher now run at the same
 * time (the poller was deliberately kept as a fallback). Without a shared
 * cursor the same notification would alert twice — once from the push, once
 * from the next poll — which is exactly the duplicate the brief warned about.
 *
 * Both delivery paths call [claimNotification] before showing anything:
 *
 *     if (!(await claimNotification(userId, row.id))) return;   // already shown
 *     show(row);
 *
 * The cursor is per user (so switching accounts on one phone does not inherit
 * the previous account's position) and persisted, so a restart does not replay
 * old alerts.
 *
 * It is kept in memory as well as in storage: the claim must be decided
 * synchronously to close the race between a push arriving and a poll result
 * landing in the same tick.
 * ============================================================
 */

const KEY_PREFIX = '@notification_cursor_v3:';

/** userId -> highest notification id claimed (undefined = not loaded yet) */
const cursors = new Map();
/** userId -> Promise, so concurrent callers do not each hit storage. */
const loading = new Map();

const storageKey = userId => `${KEY_PREFIX}${userId}`;

const ensureLoaded = async userId => {
  if (!userId) return 0;
  if (cursors.has(userId)) return cursors.get(userId);

  if (!loading.has(userId)) {
    loading.set(
      userId,
      AsyncStorage.getItem(storageKey(userId))
        .then(raw => {
          const value = raw == null ? 0 : Number(raw) || 0;
          if (!cursors.has(userId)) cursors.set(userId, value);
          return cursors.get(userId);
        })
        .catch(() => 0)
        .finally(() => loading.delete(userId)),
    );
  }

  return loading.get(userId);
};

/** Pure read; resolves to the highest id already shown for this user. */
export const getCursor = async userId => ensureLoaded(userId);

/** Forget everything for this user (called on sign-out). */
export const resetCursor = async userId => {
  if (!userId) return;
  cursors.delete(userId);

  try {
    await AsyncStorage.removeItem(storageKey(userId));
  } catch (_) {
    // Storage failure must not break sign-out.
  }
};

/**
 * On a fresh install the inbox already holds historical notifications.
 * Seeding the cursor to the newest existing id stops them from popping up as
 * if they had just happened — the same rule the polling watcher already used.
 */
export const seedCursor = async (userId, highestExistingId) => {
  if (!userId) return;
  if (!highestExistingId || highestExistingId <= 0) return;

  const current = await ensureLoaded(userId);

  if (highestExistingId > current) {
    cursors.set(userId, highestExistingId);

    try {
      await AsyncStorage.setItem(storageKey(userId), String(highestExistingId));
    } catch (_) {
      // Best effort; the in-memory value already prevents a replay this session.
    }
  }
};

/**
 * Claims a notification for display.
 * Returns true the first time this id is seen, false for every later call —
 * from ANY delivery path (FCM or polling).
 */
export const claimNotification = async (userId, notificationId) => {
  const id = Number(notificationId);

  if (!userId || !Number.isSafeInteger(id) || id <= 0) return false;

  const current = await ensureLoaded(userId);

  if (id <= current) return false;

  // Advance synchronously so a concurrent claim for the same id loses.
  cursors.set(userId, id);

  try {
    await AsyncStorage.setItem(storageKey(userId), String(id));
  } catch (_) {
    // The in-memory cursor still prevents duplicates for this session.
  }

  return true;
};