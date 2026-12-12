import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PartyPopper, X, ArrowUpRight } from 'lucide-react';
import { useAuth, loadEmployees } from '../context/AuthContext';
import Avatar from './Avatar';
import { closingsRepo } from '../lib/closingsRepo';
import { T } from '../lib/api';
import { closedDate, toAnnouncements } from '../lib/closings';
import { money } from '../lib/format';
import { findNewClosingAnnouncements, mergeClosingAnnouncementQueue, removeSeenClosingAnnouncements } from '../lib/announcementQueue';
import { canShowDashboardNotifications } from '../lib/notificationVisibility';
import { Channel, cfg, realtime } from '../lib/appwrite';

/**
 * Closing announcements are NOT a separate collection. They are the newest rows of `closings`
 * (inside a 90-day window), shown to every signed-in employee. Nothing extra is stored:
 *  - each closing is one row, so it appears exactly once however often it is fetched;
 *  - "unread" is just a timestamp kept in this browser's localStorage (no per-employee read records).
 * New ones are picked up instantly through Appwrite Realtime, with a short polling fallback and refresh-on-focus.
 */

const SEEN_KEY = 'zarrar-closings-seen';
const POLL_MS = 90 * 1000;
const MIN_GAP_MS = 10 * 1000;

const readSeen = () => { try { return localStorage.getItem(SEEN_KEY) || ''; } catch { return ''; } };
const writeSeen = (v) => { try { localStorage.setItem(SEEN_KEY, v); } catch { /* private mode */ } };

const Ctx = createContext({
  items: [], unread: 0, names: {}, seen: '', markSeen: () => {}, reload: () => {}, loading: false,
  pendingPopups: [], dismissPopup: () => {},
});
export const useAnnouncements = () => useContext(Ctx);

export function AnnouncementsProvider({ children }) {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [names, setNames] = useState({});
  const [seen, setSeen] = useState(readSeen);
  const seenRef = useRef(seen);
  seenRef.current = seen;
  const [loading, setLoading] = useState(true);
  const [pendingPopups, setPendingPopups] = useState([]);
  const known = useRef(null); // Establish a baseline on first load; only later unseen closings create popups.
  const lastLoad = useRef(0);

  const load = useCallback(async ({ force = false } = {}) => {
    // Focus, visibility and online events can fire together; keep reads throttled.
    // Realtime create events bypass the throttle so teammates see a closing promptly.
    if (!force && Date.now() - lastLoad.current < MIN_GAP_MS) return;
    lastLoad.current = Date.now();
    try {
      const [rows, emps] = await Promise.all([closingsRepo.recent(), loadEmployees()]);
      const list = toAnnouncements(rows);
      const nm = Object.fromEntries(emps.map((e) => [e.userId, e.name]));
      const initialLoad = known.current === null;
      const fresh = findNewClosingAnnouncements({
        items: list,
        knownIds: known.current,
        seenAt: seenRef.current,
        userId: user.$id,
        initialLoad,
      });
      if (fresh.length) {
        setPendingPopups((current) => mergeClosingAnnouncementQueue(current, fresh));
      }
      known.current = new Set(list.map((c) => c.id));
      setNames(nm);
      setItems(list);
    } catch {
      // Announcements are best-effort; the Paid Closings page shows errors.
    } finally {
      setLoading(false);
    }
  }, [user.$id]);

  useEffect(() => {
    let disposed = false;
    let subscription = null;
    const isActiveTab = () => document.visibilityState === 'visible' && document.hasFocus() && navigator.onLine !== false;
    const onActive = () => { if (isActiveTab()) load({ force: true }); };

    // Establish the initial baseline first so old closings do not show as new popups.
    // Then listen for fresh row creation on Appwrite Realtime across every CRM route.
    const start = async () => {
      await load({ force: true });
      if (disposed) return;
      try {
        subscription = await realtime.subscribe(
          Channel.tablesdb(cfg.db).table(T.closings).row().create(),
          (event) => {
            if (disposed || !isActiveTab()) return;
            if (event?.events?.some((name) => String(name).endsWith('.create'))) {
              load({ force: true });
            }
          },
        );
      } catch {
        // Realtime may be unavailable due to network/configuration; polling below remains active.
      }
    };
    start();

    const timer = setInterval(() => { if (isActiveTab()) load({ force: true }); }, POLL_MS);
    document.addEventListener('visibilitychange', onActive);
    window.addEventListener('focus', onActive);
    window.addEventListener('online', onActive);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onActive);
      window.removeEventListener('focus', onActive);
      window.removeEventListener('online', onActive);
      subscription?.unsubscribe?.();
    };
  }, [load]);

  const unread = useMemo(() => items.filter((c) => c.employeeId !== user.$id && c.createdAt > seen).length, [items, seen, user.$id]);
  const markSeen = useCallback(() => {
    const newest = items.reduce((latest, item) => !latest || item.createdAt > latest ? item.createdAt : latest, '');
    if (newest && newest > seen) {
      writeSeen(newest);
      seenRef.current = newest;
      setSeen(newest);
      setPendingPopups((current) => removeSeenClosingAnnouncements(current, newest));
    }
  }, [items, seen]);
  const dismissPopup = useCallback((id) => {
    setPendingPopups((current) => current.filter((item) => item.id !== id));
  }, []);

  return (
    <Ctx.Provider value={{ items, unread, names, seen, markSeen, reload: () => load({ force: true }), loading, pendingPopups, dismissPopup }}>
      {children}
    </Ctx.Provider>
  );
}

/** One announcement line: who closed which client, how much, and the payment date. */
export function AnnouncementRow({ c, name, mine }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <Avatar id={c.employeeId} size="sm" />
      <div className="min-w-0 flex-1 text-sm">
        <p>
          <Link to={`/performance/${c.employeeId}`} className="font-bold hover:underline">{mine ? 'You' : name || 'A teammate'}</Link>
          {' '}closed <span className="font-semibold">{c.clientName}</span>
          {c.company ? <span className="text-muted"> ({c.company})</span> : null}
        </p>
        <p className="mt-0.5 text-xs text-muted">
          <span className="font-bold tabular-nums text-good">{money(c.amountReceived, c.currency)}</span> received · paid {closedDate(c.closedAt)}
        </p>
      </div>
    </li>
  );
}

/** Card used on dashboards: latest paid closings. */
export function LatestClosings({ limit = 6 }) {
  const { user } = useAuth();
  const { items, names, loading } = useAnnouncements();
  return (
    <section className="card">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-sm font-bold">Latest team closings</h2>
        <Link to="/performance" className="text-xs font-semibold text-accent hover:underline">Leaderboard</Link>
      </header>
      {loading ? <p className="px-4 py-4 text-[13px] text-muted">Loading…</p> : items.length === 0
        ? <p className="px-4 py-4 text-[13px] text-muted">No paid closings in the last 90 days yet.</p>
        : <ul className="divide-y divide-line">{items.slice(0, limit).map((c) => <AnnouncementRow key={c.id} c={c} name={names[c.employeeId]} mine={c.employeeId === user.$id} />)}</ul>}
    </section>
  );
}


/**
 * Animated paid-closing popups are global across CRM routes. If the browser tab is
 * hidden, unfocused, or offline, candidates stay queued until the app is active again.
 */
function DashboardClosingToast({ closing, employeeName, onDismiss }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(closing.id), 8200);
    return () => window.clearTimeout(timer);
  }, [closing.id, onDismiss]);

  return (
    <article className="dashboard-closing-toast" role="status" aria-live="polite">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-good/10 text-good">
          <PartyPopper className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-good">New paid closing</p>
              <p className="mt-1 text-sm font-bold text-ink">{employeeName || 'A teammate'} closed a client</p>
            </div>
            <button type="button" onClick={() => onDismiss(closing.id)} className="rounded-md p-1 text-muted transition-colors hover:bg-sunken hover:text-ink" aria-label="Dismiss notification">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1 truncate text-sm font-semibold text-ink">{closing.clientName}{closing.company ? ` · ${closing.company}` : ''}</p>
          <p className="mt-1 text-xs text-muted">
            <span className="font-bold text-good">{money(closing.amountReceived, closing.currency)}</span>
            {' '}received · {closedDate(closing.closedAt)}
          </p>
          <Link to="/closings" onClick={() => onDismiss(closing.id)} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-accent hover:underline">
            View closing <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
      <div className="dashboard-closing-toast__progress" aria-hidden="true" />
    </article>
  );
}

export function DashboardClosingToasts() {
  const { pendingPopups, names, dismissPopup } = useAnnouncements();
  const [active, setActive] = useState(() => canShowDashboardNotifications({
    visibilityState: document.visibilityState, hasFocus: document.hasFocus(), online: navigator.onLine,
  }));

  useEffect(() => {
    const update = () => setActive(canShowDashboardNotifications({
      visibilityState: document.visibilityState, hasFocus: document.hasFocus(), online: navigator.onLine,
    }));
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const eligibleNow = canShowDashboardNotifications({
    visibilityState: document.visibilityState, hasFocus: document.hasFocus(), online: navigator.onLine,
  });
  if (!active || !eligibleNow || pendingPopups.length === 0) return null;

  return (
    <div className="dashboard-closing-toasts" aria-label="New team notifications">
      {pendingPopups.slice(0, 3).map((closing) => (
        <DashboardClosingToast
          key={closing.id}
          closing={closing}
          employeeName={names[closing.employeeId]}
          onDismiss={dismissPopup}
        />
      ))}
      {pendingPopups.length > 3 && (
        <div className="rounded-lg border border-line bg-surface px-4 py-2 text-center text-xs font-semibold text-muted shadow-card">
          {pendingPopups.length - 3} more closing notification{pendingPopups.length - 3 === 1 ? '' : 's'} queued
        </div>
      )}
    </div>
  );
}
