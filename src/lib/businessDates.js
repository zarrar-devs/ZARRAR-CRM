/** Calendar-date helpers for ZARRAR's business timezone. */
export const BUSINESS_TIME_ZONE = 'Asia/Karachi';
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function partsToKey(parts) {
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function businessDateKey(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  return partsToKey(parts);
}

/**
 * Read a date-only value as the stated calendar day. Timestamp values are converted
 * into the business timezone, so UTC values around midnight land on the correct day.
 */
export function businessDateKeyOf(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && DATE_KEY_RE.test(value)) {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return businessDateKey(date);
}

export function addCalendarDays(dateKey, amount) {
  if (!dateKey || !DATE_KEY_RE.test(dateKey)) return null;
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function calendarDaysBetween(fromKey, toKey) {
  if (!fromKey || !toKey) return null;
  const from = Date.parse(`${fromKey}T00:00:00.000Z`);
  const to = Date.parse(`${toKey}T00:00:00.000Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / 86_400_000);
}

/** Convert a Karachi midnight into its exact UTC instant (Pakistan has no DST). */
export function businessMidnightUtc(dateKey) {
  if (!dateKey || !DATE_KEY_RE.test(dateKey)) return null;
  const date = new Date(`${dateKey}T00:00:00+05:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function mondayOfBusinessWeek(dateKey) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.getUTCDay(); // Sunday = 0
  date.setUTCDate(date.getUTCDate() - ((day + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function formatBusinessDateRange(startKey, endKey) {
  const start = new Date(`${startKey}T00:00:00.000Z`);
  const end = new Date(`${endKey}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
  const monthDay = (d) => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(d);
  const longDate = (d) => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(d);
  if (start.getUTCFullYear() !== end.getUTCFullYear()) return `${longDate(start)} – ${longDate(end)}`;
  return `${monthDay(start)} – ${longDate(end)}`;
}

export function formatBusinessDate(dateKey) {
  if (!dateKey) return '—';
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date);
}
