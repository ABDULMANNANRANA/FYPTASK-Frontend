import { useEffect, useState } from 'react';
import { getTaskOverview } from '../services/taskOverview';

/** Fetches the current user's overall task-activity counts. Never
 * throws into the caller — a failed lookup just means no data is
 * shown, so the Settings screen keeps working regardless. */
export const useTaskOverview = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const response = await getTaskOverview();
        if (active && response?.success) setData(response.data || null);
      } catch (failure) {
        // Silent — informational card only.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);
  return { data, loading };
};
