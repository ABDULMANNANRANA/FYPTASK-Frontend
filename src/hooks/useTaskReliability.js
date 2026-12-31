import { useEffect, useState } from 'react';
import { getUserReliability } from '../services/taskReliability';

/**
 * Fetches the rule-based reliability summary for one user. Never
 * throws into the caller — a failed/forbidden lookup just means no
 * data is shown (this is an informational enhancement, not a gate),
 * so every existing assignment/forward flow keeps working exactly as
 * before even if this call fails.
 */
export const useTaskReliability = userId => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!userId) { setData(null); return; }
    let active = true;
    setLoading(true);
    setData(null);
    (async () => {
      try {
        const response = await getUserReliability(userId);
        if (active && response?.success) setData(response.data || null);
      } catch (failure) {
        // Silent: an unavailable reliability summary must never block
        // or disrupt assignment/forwarding.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [userId]);
  return { data, loading };
};
