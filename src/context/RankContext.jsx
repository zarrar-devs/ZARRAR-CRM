import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { CLOSINGS_CHANGED, closingsRepo } from '../lib/closingsRepo';
import { currentMonthKey } from '../lib/closings';
import { rankEntries } from '../lib/ranks';

/**
 * Monthly ranks for the animated rank badges. One small read (this month's closings), cached for a few
 * minutes in memory + sessionStorage, refreshed on focus and whenever a closing is added/changed.
 * Purely decorative: any failure just means "no badges", never an error for the user.
 */
const EMPTY = { month: '', ranks: new Map(), ranked: 0 };
const RankContext = createContext(EMPTY);
const CACHE_KEY = 'zarrar.ranks.v1';
const FRESH_MS = 5 * 60 * 1000;

const fromEntries = (month, entries) => ({ month, ranks: new Map(entries.map((e) => [e.employeeId, { rank: e.rank, count: e.count }])), ranked: entries.length });

function readCache() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (cached && cached.month === currentMonthKey() && Date.now() - cached.at < FRESH_MS) return cached;
  } catch { /* storage unavailable */ }
  return null;
}

export function RankProvider({ children }) {
  const { user } = useAuth();
  const [state, setState] = useState(() => { const c = readCache(); return c ? fromEntries(c.month, c.entries) : EMPTY; });
  const lastLoad = useRef(readCache()?.at || 0);

  const load = useCallback(async (force = false) => {
    if (!force && Date.now() - lastLoad.current < 60 * 1000) return;
    lastLoad.current = Date.now();
    const month = currentMonthKey();
    try {
      const entries = rankEntries(await closingsRepo.month(month), month);
      setState(fromEntries(month, entries));
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ month, entries, at: Date.now() })); } catch { /* ignore */ }
    } catch { /* decorative: keep whatever we had */ }
  }, []);

  useEffect(() => {
    if (!user) { setState(EMPTY); return undefined; }
    const cached = readCache();
    if (cached) setState((cur) => (cur.ranked || cur.ranks.size ? cur : fromEntries(cached.month, cached.entries)));
    else load(true);
    const timer = setInterval(() => load(true), FRESH_MS);
    const onFocus = () => load(false);
    const onChanged = () => load(true);
    window.addEventListener('focus', onFocus);
    window.addEventListener(CLOSINGS_CHANGED, onChanged);
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus); window.removeEventListener(CLOSINGS_CHANGED, onChanged); };
  }, [user, load]);

  const value = useMemo(() => state, [state]);
  return <RankContext.Provider value={value}>{children}</RankContext.Provider>;
}

export const useRanks = () => useContext(RankContext);
/** { rank, count } for one employee (Appwrite user id) this month, or null when unranked. */
export function useRank(id) {
  const { ranks } = useContext(RankContext);
  return id ? ranks.get(id) || null : null;
}
