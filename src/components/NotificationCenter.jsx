import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Bell, BellRing, CheckCircle2, Clock3, ExternalLink,
  RefreshCw, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinancialData } from '../context/FinancialDataContext';
import { useAnnouncements } from './Announcements';
import Avatar from './Avatar';
import { buildSmartAlerts } from '../lib/smartAlerts';
import { formatBusinessDate } from '../lib/businessDates';
import { isManager } from '../lib/roles';
import { money } from '../lib/format';
import { readPersonalData, readToolState, writePersonalData, writeToolState } from '../lib/productivity';
import { getDueNoteReminders, getReminderPopupSlot, NOTE_REMINDER_REPEAT_INTERVAL_MS } from '../lib/noteReminders';
import { relativeTime } from '../lib/relativeTime';

const ALERT_META = {
  overdue: { label: 'Overdue', tone: 'bg-bad/15 text-bad', icon: AlertTriangle, detail: (a) => `${a.daysOverdue} day${a.daysOverdue === 1 ? '' : 's'} overdue · Due ${formatBusinessDate(a.dueDate)}` },
  due_today: { label: 'Due today', tone: 'bg-bad/15 text-bad', icon: Clock3, detail: () => 'Payment is due today' },
  upcoming_payment: { label: 'Payment coming up', tone: 'bg-warn/15 text-warn', icon: Clock3, detail: (a) => `Due in ${a.daysRemaining} day${a.daysRemaining === 1 ? '' : 's'} · ${formatBusinessDate(a.dueDate)}` },
  service_ending: { label: 'Service ending', tone: 'bg-accent/15 text-accent', icon: Clock3, detail: (a) => `Ends in ${a.daysRemaining} day${a.daysRemaining === 1 ? '' : 's'} · ${formatBusinessDate(a.endDate)}` },
};

const isNotificationList = (value) => Array.isArray(value)
  && value.every((item) => item && typeof item.id === 'string' && typeof item.reminderKey === 'string');

function formatReminderDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(date);
}


export default function NotificationCenter({ userId }) {
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const { items: closingItems, unread: closingUnread, names, markSeen, seen: closingsSeenAt } = useAnnouncements();
  const { data, loading: financialLoading, refresh, asOf } = useFinancialData();
  const manager = isManager(role);
  const smartAlerts = useMemo(() => manager && data ? buildSmartAlerts(data, asOf) : [], [manager, data, asOf]);

  const [notes, setNotes] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [toast, setToast] = useState(null);
  const [open, setOpen] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [feedFilter, setFeedFilter] = useState('all');
  const [relativeNow, setRelativeNow] = useState(Date.now());
  const [financialSeenAt, setFinancialSeenAt] = useState({});
  const notificationRef = useRef([]);
  const toastRef = useRef(null);
  const toastTimer = useRef(null);
  const shownPopupSlotsRef = useRef(new Map());
  const reminderWakeTimer = useRef(null);
  const previousUserIdRef = useRef(userId);
  const boxRef = useRef(null);

  useEffect(() => {
    if (previousUserIdRef.current !== userId) {
      previousUserIdRef.current = userId;
      toastRef.current = null;
      notificationRef.current = [];
      shownPopupSlotsRef.current.clear();
      if (reminderWakeTimer.current) window.clearTimeout(reminderWakeTimer.current);
      reminderWakeTimer.current = null;
      setNotes([]);
      setNotifications([]);
      setToast(null);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }

    let active = true;

    const scheduleToastDismiss = () => {
      if (!toastRef.current || toastTimer.current) return;
      const reminderKey = toastRef.current.reminderKey;
      toastTimer.current = window.setTimeout(() => {
        if (toastRef.current?.reminderKey === reminderKey) {
          toastRef.current = null;
          setToast(null);
        }
        toastTimer.current = null;
      }, 10000);
    };

    // React StrictMode replays effects in development. Keep an already-visible popup
    // through that replay, while restarting only its visual auto-dismiss timer.
    scheduleToastDismiss();

    const scheduleNextReminderCheck = (currentNotes, records, now) => {
      if (reminderWakeTimer.current) window.clearTimeout(reminderWakeTimer.current);
      reminderWakeTimer.current = null;
      let nextAt = Number.POSITIVE_INFINITY;

      for (const note of currentNotes) {
        if (!note?.reminderAt) continue;
        const dueAt = Date.parse(note.reminderAt);
        if (!Number.isFinite(dueAt)) continue;

        if (dueAt > now) {
          nextAt = Math.min(nextAt, dueAt);
          continue;
        }

        const reminderKey = `${note.id}:${new Date(dueAt).toISOString()}:${note.reminderSetAt || ''}`;
        const legacyKey = `${note.id}:${new Date(dueAt).toISOString()}`;
        const record = records.find((item) => item.reminderKey === reminderKey)
          || (!note.reminderSetAt ? records.find((item) => item.reminderKey === legacyKey) : null);
        const savedSlot = Number.isInteger(record?.lastPopupSlot) ? record.lastPopupSlot : -1;
        const inMemorySlot = shownPopupSlotsRef.current.get(reminderKey) ?? -1;
        const lastSlot = Math.max(savedSlot, inMemorySlot);
        const currentSlot = getReminderPopupSlot(note.reminderAt, now);

        if (currentSlot > lastSlot) {
          // Another reminder popup is already on screen. The normal 5-second sync
          // will pick this one up when that popup closes.
          if (!toastRef.current) nextAt = Math.min(nextAt, now + 150);
        } else {
          nextAt = Math.min(nextAt, dueAt + (lastSlot + 1) * NOTE_REMINDER_REPEAT_INTERVAL_MS);
        }
      }

      if (Number.isFinite(nextAt)) {
        const delay = Math.max(50, Math.min(nextAt - Date.now(), 24 * 60 * 60 * 1000));
        reminderWakeTimer.current = window.setTimeout(() => {
          reminderWakeTimer.current = null;
          sync();
        }, delay);
      }
    };

    const sync = () => {
      const noteResult = readPersonalData(userId, 'notes');
      const notificationResult = readToolState(userId, 'note-reminder-notifications', []);
      const savedNotifications = isNotificationList(notificationResult.data) ? notificationResult.data : [];
      if (!active) return;

      const currentNotes = noteResult.data || [];
      setNotes(currentNotes);
      setStorageError(noteResult.error || notificationResult.error || '');

      const now = Date.now();
      const dueNotes = getDueNoteReminders(currentNotes, now);
      const nextNotifications = [...savedNotifications];
      let changed = false;

      // The bell receives one permanent entry per reminder, only once the scheduled time arrives.
      for (const reminder of dueNotes) {
        let existingIndex = nextNotifications.findIndex((item) => item.reminderKey === reminder.reminderKey);
        // Migrate reminders saved by the previous release (which did not include reminderSetAt)
        // instead of creating a duplicate notification in the new single bell.
        const legacyKey = `${reminder.id}:${new Date(reminder.dueAt).toISOString()}`;
        if (existingIndex === -1 && !reminder.reminderSetAt) {
          existingIndex = nextNotifications.findIndex((item) => item.reminderKey === legacyKey);
        }
        if (existingIndex === -1) {
          nextNotifications.push({
            id: `note-reminder-${encodeURIComponent(reminder.reminderKey)}`,
            reminderKey: reminder.reminderKey,
            noteId: reminder.id,
            title: reminder.title || 'Untitled note',
            reminderAt: reminder.reminderAt,
            createdAt: new Date(now).toISOString(),
            deliveredAt: new Date(now).toISOString(),
            read: false,
            lastPopupSlot: -1,
          });
          changed = true;
        } else {
          const existing = nextNotifications[existingIndex];
          const migrated = existing.reminderKey !== reminder.reminderKey;
          const updated = {
            ...existing,
            id: `note-reminder-${encodeURIComponent(reminder.reminderKey)}`,
            reminderKey: reminder.reminderKey,
            noteId: reminder.id,
            reminderAt: reminder.reminderAt,
            title: reminder.title || 'Untitled note',
            deliveredAt: existing.deliveredAt || new Date(now).toISOString(),
            lastPopupSlot: Number.isInteger(existing.lastPopupSlot) ? existing.lastPopupSlot : -1,
          };
          if (migrated || updated.title !== existing.title || !existing.deliveredAt || !Number.isInteger(existing.lastPopupSlot)) {
            nextNotifications[existingIndex] = updated;
            changed = true;
          }
        }
      }

      // If a note was deleted, cleared, or completed, remove its visible popup immediately.
      if (toastRef.current && !dueNotes.some((item) => item.reminderKey === toastRef.current.reminderKey)) {
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = null;
        toastRef.current = null;
        setToast(null);
      }

      // Display one popup at a time. The current 15-minute slot is stored with the single
      // bell record, so refreshes and the 5-second polling loop cannot spam the same slot.
      if (!toastRef.current) {
        for (const reminder of dueNotes) {
          const index = nextNotifications.findIndex((item) => item.reminderKey === reminder.reminderKey);
          if (index === -1) continue;
          const record = nextNotifications[index];
          const slot = getReminderPopupSlot(reminder.reminderAt, now);
          const savedSlot = Number.isInteger(record.lastPopupSlot) ? record.lastPopupSlot : -1;
          const inMemorySlot = shownPopupSlotsRef.current.get(reminder.reminderKey) ?? -1;
          const lastPopupSlot = Math.max(savedSlot, inMemorySlot);
          if (slot <= lastPopupSlot) continue;

          const updated = {
            ...record,
            lastPopupSlot: slot,
            lastPopupAt: new Date(now).toISOString(),
          };
          nextNotifications[index] = updated;
          changed = true;
          toastRef.current = { ...updated, reminderKey: reminder.reminderKey };
          shownPopupSlotsRef.current.set(reminder.reminderKey, slot);
          setToast(toastRef.current);
          if (toastTimer.current) window.clearTimeout(toastTimer.current);
          toastTimer.current = null;
          scheduleToastDismiss();
          break;
        }
      }

      if (changed) {
        const compact = nextNotifications.slice(-150);
        const saved = writeToolState(userId, 'note-reminder-notifications', compact);
        if (saved.ok) {
          notificationRef.current = compact;
          setNotifications(compact);
        } else {
          notificationRef.current = savedNotifications;
          setNotifications(savedNotifications);
          setStorageError(saved.error || 'Could not save reminder notifications.');
        }
      } else {
        notificationRef.current = savedNotifications;
        setNotifications(savedNotifications);
      }
      scheduleNextReminderCheck(currentNotes, nextNotifications, now);
    };

    sync();
    const timer = window.setInterval(sync, 5000);
    const onStorage = (event) => {
      if (!event.key || event.key.includes(encodeURIComponent(String(userId)))) sync();
    };
    const onFocus = () => sync();
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
      if (reminderWakeTimer.current) window.clearTimeout(reminderWakeTimer.current);
      reminderWakeTimer.current = null;
      // Do not clear toastRef here: StrictMode performs a setup/cleanup/setup replay.
    };
  }, [userId]);

  useEffect(() => {
    const close = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const visibleNotifications = useMemo(() => notifications.filter((item) => item.deliveredAt || Date.parse(item.reminderAt) <= Date.now()), [notifications]);
  const unreadNotes = useMemo(() => visibleNotifications.filter((item) => !item.read).length, [visibleNotifications]);
  const badgeCount = unreadNotes + closingUnread + smartAlerts.length;
  const noteById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes]);

  // Persist when a financial alert first appeared on this browser. This gives the feed
  // a stable "12m ago" timestamp instead of resetting it every time the panel is opened.
  useEffect(() => {
    if (financialLoading || !data) return;
    const storageKey = `zarrar-notification-first-seen:${userId || 'guest'}`;
    let saved = {};
    try {
      saved = JSON.parse(window.localStorage.getItem(storageKey) || '{}');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    } catch { saved = {}; }
    let changed = false;
    const activeIds = new Set(smartAlerts.map((alert) => alert.id));
    Object.keys(saved).forEach((id) => {
      if (!activeIds.has(id)) { delete saved[id]; changed = true; }
    });
    const now = new Date().toISOString();
    smartAlerts.forEach((alert) => {
      if (!saved[alert.id]) { saved[alert.id] = now; changed = true; }
    });
    if (changed) {
      try { window.localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* local storage may be unavailable */ }
    }
    setFinancialSeenAt(saved);
  }, [userId, smartAlerts, financialLoading, data]);

  useEffect(() => {
    const timer = window.setInterval(() => setRelativeNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const feedItems = useMemo(() => {
    const reminderItems = visibleNotifications.map((item) => {
      const currentNote = noteById.get(item.noteId);
      const currentDueAt = currentNote?.reminderAt ? Date.parse(currentNote.reminderAt) : Number.NaN;
      const currentReminderKey = Number.isFinite(currentDueAt)
        ? `${currentNote.id}:${new Date(currentDueAt).toISOString()}:${currentNote.reminderSetAt || ''}`
        : null;
      const isCurrentReminder = currentReminderKey === item.reminderKey;
      const status = item.completedAt
        ? 'Marked done'
        : isCurrentReminder
          ? 'Still active · repeats every 15 minutes until done'
          : currentNote
            ? 'Reminder was cleared or changed'
            : 'This note was deleted';
      return {
        id: `reminder:${item.id}`,
        kind: 'reminder',
        title: `Reminder: ${item.title || 'Untitled note'}`,
        description: `You scheduled this for ${formatReminderDate(item.reminderAt)}.`,
        status,
        timestamp: Date.parse(item.deliveredAt || item.createdAt || item.reminderAt) || relativeNow,
        unread: !item.read,
        icon: Clock3,
        tone: 'notification-icon--reminder',
        tag: 'Reminder',
        actionLabel: currentNote ? 'Open note' : '',
        action: currentNote ? () => openNote(item.noteId) : null,
      };
    });

    const financeItems = smartAlerts.map((alert) => {
      const meta = ALERT_META[alert.type] || ALERT_META.due_today;
      const title = alert.type === 'overdue'
        ? `${alert.clientName} has an overdue payment`
        : alert.type === 'due_today'
          ? `${alert.clientName} has a payment due today`
          : alert.type === 'upcoming_payment'
            ? `Payment from ${alert.clientName} is coming up`
            : `${alert.clientName}'s service is ending soon`;
      const dueText = alert.type === 'service_ending'
        ? `Ends ${formatBusinessDate(alert.endDate)} (${alert.daysRemaining} day${alert.daysRemaining === 1 ? '' : 's'}).`
        : alert.type === 'overdue'
          ? `Was due ${formatBusinessDate(alert.dueDate)} · ${alert.daysOverdue} day${alert.daysOverdue === 1 ? '' : 's'} overdue.`
          : alert.type === 'due_today'
            ? `Payment is due ${formatBusinessDate(alert.dueDate)}.`
            : `Due ${formatBusinessDate(alert.dueDate)} · in ${alert.daysRemaining} day${alert.daysRemaining === 1 ? '' : 's'}.`;
      const balanceText = alert.type !== 'service_ending'
        ? `${money(alert.outstanding, alert.currency)} still outstanding. `
        : '';
      return {
        id: `finance:${alert.id}`,
        kind: 'finance',
        title,
        description: `${alert.serviceName || 'Client service'} · ${balanceText}${dueText}`,
        status: alert.type === 'overdue' ? 'Needs attention now' : alert.type === 'service_ending' ? 'Check renewal' : 'Review schedule',
        timestamp: Date.parse(financialSeenAt[alert.id]) || relativeNow,
        unread: true,
        icon: meta.icon,
        tone: alert.type === 'overdue' || alert.type === 'due_today' ? 'notification-icon--urgent' : 'notification-icon--finance',
        tag: alert.type === 'service_ending' ? 'Service' : 'Payment',
        actionLabel: alert.clientId ? 'Review client' : '',
        href: alert.clientId ? `/clients/${alert.clientId}` : '',
      };
    });

    const teamItems = closingItems.map((closing) => {
      const employeeName = closing.employeeId === user?.$id ? 'You' : (names[closing.employeeId] || 'A teammate');
      const when = closing.createdAt || closing.closedAt;
      return {
        id: `team:${closing.id}`,
        kind: 'team',
        avatarId: closing.employeeId,
        title: `${employeeName} closed ${closing.clientName || 'a client'}`,
        description: `${money(closing.amountReceived, closing.currency)} received · Paid ${formatBusinessDate(closing.closedAt)}.`,
        status: closing.employeeId === user?.$id ? 'Your closing' : 'Team update',
        timestamp: Date.parse(when) || relativeNow,
        unread: closing.employeeId !== user?.$id && Boolean(closing.createdAt && closing.createdAt > (closingsSeenAt || '')),
        icon: CheckCircle2,
        tone: 'notification-icon--team',
        tag: 'Team update',
        actionLabel: 'View closing',
        href: '/closings',
      };
    });

    return [...reminderItems, ...financeItems, ...teamItems].sort((a, b) => b.timestamp - a.timestamp);
  }, [visibleNotifications, noteById, smartAlerts, financialSeenAt, closingItems, names, user?.$id, closingsSeenAt, relativeNow]);

  const filteredFeed = useMemo(() => feedFilter === 'all'
    ? feedItems
    : feedItems.filter((item) => item.kind === feedFilter), [feedItems, feedFilter]);

  const markNotificationsRead = () => {
    const now = Date.now();
    const next = notificationRef.current.map((item) => (
      item.deliveredAt || Date.parse(item.reminderAt) <= now ? { ...item, read: true } : item
    ));
    const result = writeToolState(userId, 'note-reminder-notifications', next);
    if (result.ok) {
      notificationRef.current = next;
      setNotifications(next);
    } else setStorageError(result.error || 'Could not update notification status.');
  };

  const toggleNotifications = () => {
    if (!open) {
      markSeen();
      markNotificationsRead();
    }
    setOpen((value) => !value);
  };

  const openNote = (noteId) => {
    toastRef.current = null;
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = null;
    setToast(null);
    setOpen(false);
    if (noteId && noteById.has(noteId)) navigate('/tools', { state: { openNoteId: noteId } });
  };

  const markDone = (noteId) => {
    const result = readPersonalData(userId, 'notes');
    const currentNotes = result.data || [];
    const activeNote = currentNotes.find((note) => note.id === noteId);
    if (!activeNote?.reminderAt) {
      toastRef.current = null;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
      setToast(null);
      return;
    }
    const activeReminderKey = `${noteId}:${new Date(activeNote.reminderAt).toISOString()}:${activeNote.reminderSetAt || ''}`;
    if (toastRef.current?.reminderKey && activeReminderKey !== toastRef.current.reminderKey) {
      toastRef.current = null;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
      setToast(null);
      return;
    }
    const timestamp = new Date().toISOString();
    const next = currentNotes.map((note) => note.id === noteId
      ? { ...note, reminderAt: null, reminderCompletedAt: timestamp, updatedAt: timestamp }
      : note);
    const saved = writePersonalData(userId, 'notes', next);
    if (!saved.ok) {
      setStorageError(saved.error || 'Could not update this reminder.');
      return;
    }
    setNotes(next);

    const reminderKey = `${noteId}:${new Date(activeNote.reminderAt).toISOString()}:${activeNote.reminderSetAt || ''}`;
    const updatedNotifications = notificationRef.current.map((item) => item.reminderKey === reminderKey
      ? { ...item, read: true, completedAt: timestamp }
      : item);
    const notificationSave = writeToolState(userId, 'note-reminder-notifications', updatedNotifications);
    if (notificationSave.ok) {
      notificationRef.current = updatedNotifications;
      setNotifications(updatedNotifications);
    }
    toastRef.current = null;
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = null;
    setToast(null);
  };

  return (
    <>
      <div ref={boxRef} className="relative">
        <button
          type="button"
          className="btn btn-ghost relative px-2.5"
          onClick={toggleNotifications}
          aria-label={badgeCount ? `${badgeCount} notifications` : 'Open notifications'}
          aria-expanded={open}
          aria-haspopup="dialog"
          title="Notifications"
        >
          <Bell className="h-4 w-4" />
          {badgeCount > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-bad px-1 text-[10px] font-bold text-white">{badgeCount > 99 ? '99+' : badgeCount}</span>}
        </button>

        {open && (
          <section className="notification-center-panel card absolute right-0 z-[60] mt-2 w-[min(29rem,calc(100vw-1.5rem))] overflow-hidden shadow-2xl" role="dialog" aria-label="Notifications">
            <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold tracking-tight">Notifications</h2>
                  {feedItems.length > 0 && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-bold text-accent">{feedItems.length} updates</span>}
                </div>
                <p className="mt-1 text-xs text-muted">Your reminders, client actions and team activity.</p>
              </div>
              <button type="button" className="rounded-full p-2 text-muted transition hover:bg-sunken hover:text-ink" onClick={() => setOpen(false)} aria-label="Close notifications"><X className="h-4 w-4" /></button>
            </header>

            <div className="notification-filterbar flex items-center gap-1.5 overflow-x-auto px-3 pb-3 sm:px-4">
              {[
                { id: 'all', label: 'All' },
                { id: 'reminder', label: 'Reminders' },
                { id: 'finance', label: 'Client actions' },
                { id: 'team', label: 'Team' },
              ].map((filter) => (
                <button key={filter.id} type="button" onClick={() => setFeedFilter(filter.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${feedFilter === filter.id ? 'bg-ink text-surface shadow-sm' : 'bg-sunken text-muted hover:text-ink'}`} aria-pressed={feedFilter === filter.id}>
                  {filter.label}
                </button>
              ))}
              {manager && <button type="button" onClick={refresh} disabled={financialLoading} title="Refresh client alerts" aria-label="Refresh client alerts" className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-sunken hover:text-accent disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${financialLoading ? 'animate-spin' : ''}`} /></button>}
            </div>

            {storageError && <p className="mx-4 mb-2 rounded-xl bg-bad/10 px-3 py-2 text-xs text-bad">{storageError}</p>}
            <div className="notification-feed-scroll">
              {filteredFeed.length === 0 ? (
                <div className="flex min-h-52 flex-col items-center justify-center px-6 py-10 text-center">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/10 text-accent"><BellRing className="h-5 w-5" /></span>
                  <p className="mt-3 text-sm font-extrabold">You're all caught up</p>
                  <p className="mt-1 max-w-xs text-xs leading-5 text-muted">When something needs your attention, you'll see it here with a clear next step.</p>
                </div>
              ) : (
                <ul className="notification-feed-list">
                  {filteredFeed.map((item) => {
                    const Icon = item.icon;
                    const card = (
                      <>
                        {item.avatarId ? <Avatar id={item.avatarId} size="md" /> : <span className={`notification-feed-icon ${item.tone}`}><Icon className="h-[18px] w-[18px]" /></span>}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-3">
                            <span className="min-w-0 text-[13px] font-extrabold leading-5 text-ink">{item.title}</span>
                            <span className="shrink-0 pt-0.5 text-[10px] font-semibold tabular-nums text-muted">{relativeTime(item.timestamp, relativeNow)}</span>
                          </span>
                          <span className="mt-1 block text-xs leading-[1.55] text-muted">{item.description}</span>
                          <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="notification-feed-tag">{item.tag}</span>
                            <span className={`text-[10px] font-semibold ${item.kind === 'reminder' && item.status.startsWith('Still active') ? 'text-accent' : item.kind === 'finance' ? 'text-warn' : 'text-muted'}`}>{item.status}</span>
                          </span>
                          {item.actionLabel && <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-accent">{item.actionLabel}<ExternalLink className="h-3 w-3" /></span>}
                        </span>
                        {item.unread && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                      </>
                    );

                    return (
                      <li key={item.id} className="notification-feed-row">
                        {item.action ? (
                          <button type="button" onClick={item.action} className="notification-feed-card w-full text-left">{card}</button>
                        ) : item.href ? (
                          <Link to={item.href} onClick={() => setOpen(false)} className="notification-feed-card">{card}</Link>
                        ) : (
                          <article className="notification-feed-card">{card}</article>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <footer className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <span className="text-[10px] text-muted">Times shown in your local time zone</span>
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <Link to="/performance" onClick={() => setOpen(false)} className="text-accent hover:underline">Team activity</Link>
                <Link to="/closings" onClick={() => setOpen(false)} className="text-accent hover:underline">All closings</Link>
              </div>
            </footer>
          </section>
        )}
      </div>

      {toast && (
        <aside className="fixed bottom-5 right-5 z-[70] w-[min(25rem,calc(100vw-2rem))] animate-in slide-in-from-bottom-3 rounded-xl border border-accent/25 bg-surface p-4 shadow-2xl" role="status" aria-live="polite">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><BellRing className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div><p className="text-[11px] font-extrabold uppercase tracking-wide text-accent">Reminder due</p><p className="mt-1 truncate text-sm font-bold">{toast.title}</p></div>
                <button type="button" onClick={() => { toastRef.current = null; if (toastTimer.current) window.clearTimeout(toastTimer.current); toastTimer.current = null; setToast(null); }} className="rounded-md p-1 text-muted hover:bg-sunken" aria-label="Dismiss reminder popup"><X className="h-4 w-4" /></button>
              </div>
              <p className="mt-1 text-xs text-muted">You asked to be reminded now · {formatReminderDate(toast.reminderAt)}</p>
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-2.5">
                <button type="button" className="text-xs font-bold text-accent hover:underline" onClick={() => openNote(toast.noteId)}><ExternalLink className="mr-1 inline h-3.5 w-3.5" />Open note</button>
                <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-good hover:underline" onClick={() => markDone(toast.noteId)}><CheckCircle2 className="h-3.5 w-3.5" />Mark Done</button>
              </div>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
