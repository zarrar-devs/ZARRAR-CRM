import { useCallback, useEffect, useState } from 'react';
import { readPersonalData, writePersonalData } from '../lib/productivity';

/** Small, employee-private browser storage. The Appwrite user ID is the namespace; no data is sent to Appwrite. */
export function usePersonalStore(userId, kind) {
  const [items, setItems] = useState([]);
  const [loadedUserId, setLoadedUserId] = useState(null);
  const [status, setStatus] = useState({ loading: true, error: '', readError: false, savedAt: null });

  useEffect(() => {
    if (!userId) {
      setItems([]);
      setLoadedUserId(null);
      setStatus({ loading: false, error: '', readError: false, savedAt: null });
      return;
    }
    setItems([]);
    setLoadedUserId(null);
    setStatus({ loading: true, error: '', readError: false, savedAt: null });
    const result = readPersonalData(userId, kind);
    setItems(result.data);
    setLoadedUserId(userId);
    setStatus({ loading: false, error: result.error || '', readError: Boolean(result.error), savedAt: null });
  }, [userId, kind]);

  const save = useCallback((nextItems) => {
    if (status.readError) {
      setStatus((s) => ({ ...s, error: 'Saved data could not be read. Import a valid backup before making changes so existing data is not overwritten.' }));
      return false;
    }
    if (!userId || loadedUserId !== userId) {
      setStatus((s) => ({ ...s, error: 'Your personal workspace is still loading. Try saving again in a moment.' }));
      return false;
    }
    setItems(nextItems);
    const result = writePersonalData(userId, kind, nextItems);
    setStatus((s) => ({ ...s, error: result.error || '', savedAt: result.ok ? new Date().toISOString() : s.savedAt }));
    return result.ok;
  }, [userId, kind, loadedUserId, status.readError]);

  // Imports replace an entire personal list, so do not change the visible list unless storage succeeds.
  const replace = useCallback((nextItems) => {
    if (!userId || loadedUserId !== userId) {
      setStatus((s) => ({ ...s, error: 'Your personal workspace is still loading. Try importing again in a moment.' }));
      return false;
    }
    const result = writePersonalData(userId, kind, nextItems);
    if (result.ok) setItems(nextItems);
    setStatus((s) => ({ ...s, error: result.error || '', readError: result.ok ? false : s.readError, savedAt: result.ok ? new Date().toISOString() : s.savedAt }));
    return result.ok;
  }, [userId, kind, loadedUserId]);

  // Never expose a previous account's notes during the render before the user-change effect runs.
  return { items: loadedUserId === userId ? items : [], save, replace, status };
}
