import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';

const pad = (value) => String(value).padStart(2, '0');

export function dateKeyFromDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function displayDate(value, options = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) {
  const parsed = parseDateKey(value);
  return parsed ? new Intl.DateTimeFormat(undefined, options).format(parsed) : '';
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/** A lightweight calendar picker that stores date-only values as YYYY-MM-DD. */
export function DatePicker({
  value = '',
  onChange,
  min,
  max,
  disabled = false,
  placeholder = 'Choose a date',
  ariaLabel = 'Choose date',
  className = '',
  clearable = true,
  todayLabel = 'Today',
}) {
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => {
    const selected = parseDateKey(value);
    const start = selected || new Date();
    return new Date(start.getFullYear(), start.getMonth(), 1);
  });
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const todayKey = dateKeyFromDate(new Date());

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const panelWidth = Math.min(288, window.innerWidth - 16);
      const panelHeight = 352;
      const top = window.innerHeight - rect.bottom >= panelHeight + 12 || rect.top < panelHeight + 12
        ? rect.bottom + 8
        : rect.top - panelHeight - 8;
      setPosition({ top: clamp(top, 8, Math.max(8, window.innerHeight - panelHeight - 8)), left: clamp(rect.left, 8, Math.max(8, window.innerWidth - panelWidth - 8)) });
    };
    updatePosition();
    const closeOutside = (event) => {
      if (!triggerRef.current?.contains(event.target) && !panelRef.current?.contains(event.target)) setOpen(false);
    };
    const closeEscape = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const selected = parseDateKey(value);
    const date = selected || new Date();
    setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  }, [value, open]);

  const days = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      return { date, key: dateKeyFromDate(date), inMonth: date.getMonth() === month.getMonth() };
    });
  }, [month]);

  const changeMonth = (amount) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  const chooseDate = (key) => { onChange?.(key); setOpen(false); };
  const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(month);

  return (
    <div className={`relative min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className="input flex min-h-[38px] w-full items-center gap-2 text-left font-medium transition hover:border-accent/50 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-accent" />
        <span className={`min-w-0 flex-1 truncate ${value ? 'text-ink' : 'text-muted'}`}>{value ? displayDate(value) : placeholder}</span>
        <ChevronRight className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : 'rotate-0'}`} />
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Choose a date"
          className="fixed z-[90] w-[min(18rem,calc(100vw-1rem))] rounded-xl border border-line bg-surface p-3 text-ink shadow-2xl"
          style={{ top: position.top, left: position.left }}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-muted transition hover:bg-sunken hover:text-ink" onClick={() => changeMonth(-1)} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
            <p className="text-sm font-extrabold">{monthTitle}</p>
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-muted transition hover:bg-sunken hover:text-ink" onClick={() => changeMonth(1)} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wide text-muted">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((label) => <span key={label} className="py-1">{label}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {days.map(({ date, key, inMonth }) => {
              const blocked = (min && key < min) || (max && key > max);
              const selected = key === value;
              const today = key === todayKey;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={Boolean(blocked)}
                  onClick={() => chooseDate(key)}
                  aria-label={displayDate(key, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                  aria-pressed={selected}
                  className={`grid h-9 place-items-center rounded-lg text-xs font-semibold transition ${selected ? 'bg-accent text-white shadow-sm dark:text-bg' : today ? 'border border-accent/50 text-accent' : inMonth ? 'text-ink hover:bg-sunken' : 'text-muted/45 hover:bg-sunken'} ${blocked ? 'cursor-not-allowed opacity-25 hover:bg-transparent' : ''}`}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <button type="button" onClick={() => chooseDate(todayKey)} disabled={(min && todayKey < min) || (max && todayKey > max)} className="rounded-lg px-3 py-2 text-xs font-bold text-accent transition hover:bg-accent/10 disabled:opacity-40">{todayLabel}</button>
            {clearable && <button type="button" onClick={() => chooseDate('')} className="rounded-lg px-3 py-2 text-xs font-semibold text-muted transition hover:bg-sunken hover:text-ink">Clear date</button>}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Date + a compact 12-hour time selector, returned as an ISO timestamp. */
export function DateTimePicker({ value = '', onChange, disabled = false, className = '' }) {
  const parsed = value ? new Date(value) : null;
  const valid = parsed && !Number.isNaN(parsed.getTime());
  const dateValue = valid ? dateKeyFromDate(parsed) : '';
  const initialHour24 = valid ? parsed.getHours() : 9;
  const [time, setTime] = useState({
    hour: String(initialHour24 % 12 || 12),
    minute: pad(valid ? parsed.getMinutes() : 0),
    period: initialHour24 >= 12 ? 'PM' : 'AM',
  });

  useEffect(() => {
    const nextDate = value ? new Date(value) : null;
    if (!nextDate || Number.isNaN(nextDate.getTime())) {
      setTime({ hour: '9', minute: '00', period: 'AM' });
      return;
    }
    const hour24 = nextDate.getHours();
    setTime({ hour: String(hour24 % 12 || 12), minute: pad(nextDate.getMinutes()), period: hour24 >= 12 ? 'PM' : 'AM' });
  }, [value]);

  const commit = (nextDate, nextTime) => {
    if (!nextDate) { onChange?.(null); return; }
    let hour24 = Number(nextTime.hour) % 12;
    if (nextTime.period === 'PM') hour24 += 12;
    const local = new Date(`${nextDate}T${pad(hour24)}:${nextTime.minute}:00`);
    if (!Number.isNaN(local.getTime())) onChange?.(local.toISOString());
  };

  const updateTime = (patch) => {
    const nextTime = { ...time, ...patch };
    setTime(nextTime);
    if (dateValue) commit(dateValue, nextTime);
  };

  const hours = Array.from({ length: 12 }, (_, index) => String(index + 1));
  const minutes = Array.from({ length: 60 }, (_, index) => pad(index));

  return (
    <div className={`grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] ${className}`}>
      <DatePicker value={dateValue} onChange={(nextDate) => commit(nextDate, time)} disabled={disabled} ariaLabel="Reminder date" placeholder="Choose reminder date" />
      <div className="flex items-center gap-1.5 rounded-xl border border-line bg-surface p-1.5">
        <Clock3 className="ml-1 h-4 w-4 shrink-0 text-accent" />
        <select aria-label="Hour" className="h-9 rounded-lg bg-sunken px-2 text-sm font-semibold text-ink outline-none focus:ring-2 focus:ring-accent/20" value={time.hour} onChange={(event) => updateTime({ hour: event.target.value })} disabled={disabled}>{hours.map((hour) => <option key={hour} value={hour}>{hour}</option>)}</select>
        <span className="font-bold text-muted">:</span>
        <select aria-label="Minute" className="h-9 rounded-lg bg-sunken px-2 text-sm font-semibold text-ink outline-none focus:ring-2 focus:ring-accent/20" value={time.minute} onChange={(event) => updateTime({ minute: event.target.value })} disabled={disabled}>{minutes.map((minute) => <option key={minute} value={minute}>{minute}</option>)}</select>
        <select aria-label="AM or PM" className="h-9 rounded-lg bg-sunken px-2 text-sm font-bold text-ink outline-none focus:ring-2 focus:ring-accent/20" value={time.period} onChange={(event) => updateTime({ period: event.target.value })} disabled={disabled}><option value="AM">AM</option><option value="PM">PM</option></select>
      </div>
    </div>
  );
}
