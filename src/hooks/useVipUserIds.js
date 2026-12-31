import { useEffect, useState } from 'react';
import { getVipUserIds } from '../services/vipPersons';

/**
 * The signed-in user's own VIP-matched registered user ids, as a Set
 * for quick `.has(userId)` checks. Fails silently to an empty set —
 * this only drives a cosmetic badge, so it must never block a screen.
 */
export const useVipUserIds = () => {
  const [vipUserIds, setVipUserIds] = useState(() => new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await getVipUserIds();
        const ids = Array.isArray(response?.data) ? response.data : [];
        if (active) setVipUserIds(new Set(ids));
      } catch (failure) {
        // Silent — VIP badges are informational only.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  return { vipUserIds, loading };
};
