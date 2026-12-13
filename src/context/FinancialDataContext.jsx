import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { listAll, FINANCIAL_DATA_CHANGED_EVENT, T } from '../lib/api';
import { isManager } from '../lib/roles';
import { addCalendarDays, businessDateKey, businessMidnightUtc } from '../lib/businessDates';

const MIN_REFRESH_GAP_MS = 3_000;

const Ctx = createContext({
  data: null, loading: false, error: null, asOf: new Date(), refresh: async () => {},
});
export const useFinancialData = () => useContext(Ctx);

/**
 * One in-memory financial snapshot for manager-only UI. It reads existing Appwrite rows
 * once, shares them between alerts and the dashboard brief, and refreshes after relevant
 * writes or when the browser tab becomes active. It never writes business data.
 */
export function FinancialDataProvider({ children }) {
  const { role, user } = useAuth();
  const manager = isManager(role);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(manager);
  const [error, setError] = useState(null);
  const [asOf, setAsOf] = useState(() => new Date());
  const lastLoadedAt = useRef(0);
  const inFlight = useRef(null);
  const hasData = useRef(false);

  const refresh = useCallback(async (force = false) => {
    if (!manager || !user?.$id) return;
    if (!force && Date.now() - lastLoadedAt.current < MIN_REFRESH_GAP_MS) {
      setAsOf(new Date());
      return;
    }
    if (inFlight.current) return inFlight.current;

    if (!hasData.current) setLoading(true);
    setError(null);
    const request = Promise.all([
      listAll(T.clients),
      listAll(T.clientServices),
      listAll(T.payments),
      listAll(T.expenses),
    ]).then(([clients, services, payments, expenses]) => {
      setData({ clients, services, payments, expenses });
      hasData.current = true;
      setAsOf(new Date());
      setError(null);
    }).catch((loadError) => {
      setError(loadError);
    }).finally(() => {
      lastLoadedAt.current = Date.now();
      setLoading(false);
      inFlight.current = null;
    });
    inFlight.current = request;
    return request;
  }, [manager, user?.$id]);

  useEffect(() => {
    if (!manager) {
      setData(null);
      hasData.current = false;
      setLoading(false);
      setError(null);
      return undefined;
    }
    refresh(true);
    const onChanged = () => {
      // A write can finish while the initial load is in flight. Refresh again after it
      // completes so the shared snapshot cannot remain one write behind.
      if (inFlight.current) inFlight.current.then(() => refresh(true));
      else refresh(true);
    };
    const onActive = () => {
      if (document.visibilityState === 'visible') refresh(false);
    };
    window.addEventListener(FINANCIAL_DATA_CHANGED_EVENT, onChanged);
    window.addEventListener('focus', onActive);
    document.addEventListener('visibilitychange', onActive);
    return () => {
      window.removeEventListener(FINANCIAL_DATA_CHANGED_EVENT, onChanged);
      window.removeEventListener('focus', onActive);
      document.removeEventListener('visibilitychange', onActive);
    };
  }, [manager, user?.$id, refresh]);

  // Recalculate date-based alerts and the weekly date range at the next Karachi midnight,
  // without polling Appwrite or storing derived business data.
  useEffect(() => {
    if (!manager) return undefined;
    const tomorrow = addCalendarDays(businessDateKey(asOf), 1);
    const midnight = businessMidnightUtc(tomorrow);
    if (!midnight) return undefined;
    const timer = window.setTimeout(() => setAsOf(new Date()), Math.max(1000, midnight.getTime() - Date.now() + 50));
    return () => window.clearTimeout(timer);
  }, [manager, asOf]);

  const value = useMemo(() => ({
    data: manager ? data : null,
    loading: manager ? loading : false,
    error: manager ? error : null,
    asOf,
    refresh: () => refresh(true),
  }), [manager, data, loading, error, asOf, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
