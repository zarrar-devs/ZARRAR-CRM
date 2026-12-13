/**
 * Paid-closing business logic. PURE functions only: no Appwrite, no React, no network.
 * This is the part of the data model that must survive a future database migration, so it only
 * works on plain objects shaped like the `closings` table (see docs/SCHEMA.md):
 *
 *   { id, employeeId, clientName, company, serviceId, amountReceived, currency, closedAt, voidedAt, createdAt }
 *
 * Rules
 *  - A closing exists only after payment was received. amountReceived is the only money that is ever summed.
 *  - Voided closings are kept (audit trail) but never counted.
 *  - closedAt is a calendar DATE stored as 12:00 UTC of that day, so the month a closing belongs to is
 *    simply the first 7 characters of the ISO string. It never shifts with the viewer's time zone.
 *  - Currencies are never added together: every amount total is grouped per currency.
 *  - Leaderboards, totals and history are CALCULATED from closing rows. Nothing derived is stored.
 */

export const ANNOUNCEMENT_DAYS = 90;
export const CLOSING_CURRENCIES = ['USD', 'GBP', 'EUR', 'PKR', 'AED', 'CAD', 'AUD'];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/* ---------- dates ---------- */

/** 'YYYY-MM-DD' (from <input type="date">) -> stored value. */
export const toClosedAt = (ymd) => (ymd ? `${ymd}T12:00:00.000Z` : null);
/** stored value -> 'YYYY-MM-DD' */
export const closedDay = (iso) => String(iso || '').slice(0, 10);
/** stored value -> 'YYYY-MM' */
export const monthOf = (iso) => String(iso || '').slice(0, 7);

/** Today's calendar date in the viewer's own time zone, as 'YYYY-MM-DD'. */
export function todayYmd(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export const currentMonthKey = (now = new Date()) => todayYmd(now).slice(0, 7);

/** '2026-12' -> 'December 2026' */
export function monthLong(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** '2026-12' -> 'Dec' */
export function monthShort(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
}
/** stored value -> '09 Dec 2026' (never shifted by time zone) */
export function closedDate(iso) {
  if (!iso) return '-';
  const [y, m, d] = closedDay(iso).split('-').map(Number);
  if (!y || !m || !d) return '-';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function addMonths(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
/** Inclusive-start / exclusive-end ISO bounds of a month, for database range queries. */
export const monthBounds = (key) => [`${key}-01T00:00:00.000Z`, `${addMonths(key, 1)}-01T00:00:00.000Z`];

/** Months from the earliest closing up to the current month, newest first. Always contains the current month. */
export function availableMonths(closings, now = new Date()) {
  const cur = currentMonthKey(now);
  let first = cur;
  closings.forEach((c) => { const k = monthOf(c.closedAt); if (k && k < first) first = k; });
  const out = [];
  for (let k = cur, guard = 0; k >= first && guard < 600; k = addMonths(k, -1), guard++) out.push(k);
  return out;
}

/* ---------- counting ---------- */

export const isCounted = (c) => !c.voidedAt;
export const counted = (closings) => closings.filter(isCounted);

/** { USD: 1200.5 } from a list of closings (voided ones ignored). */
export function sumByCurrency(closings) {
  const out = {};
  counted(closings).forEach((c) => { out[c.currency] = round2((out[c.currency] || 0) + (Number(c.amountReceived) || 0)); });
  return out;
}

export function currenciesOf(closings) {
  const n = {};
  counted(closings).forEach((c) => { n[c.currency] = (n[c.currency] || 0) + 1; });
  return Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b));
}

/** Average amount received per closing in ONE currency (never mixes currencies). null when there are none. */
export function averageDeal(closings, currency) {
  const list = counted(closings).filter((c) => c.currency === currency);
  if (!list.length) return null;
  return round2(list.reduce((s, c) => s + (Number(c.amountReceived) || 0), 0) / list.length);
}

export const inMonth = (closings, key) => closings.filter((c) => monthOf(c.closedAt) === key);
export const byEmployee = (closings, employeeId) => closings.filter((c) => c.employeeId === employeeId);

/** { count, amounts:{USD:..}, lastClosedAt } for one list of closings. */
export function summarize(closings) {
  const list = counted(closings);
  let last = null;
  list.forEach((c) => { if (!last || c.closedAt > last) last = c.closedAt; });
  return { count: list.length, amounts: sumByCurrency(list), lastClosedAt: last };
}

/* ---------- leaderboard ---------- */

/**
 * Ranking for one month. Primary: number of paid closings. Tie-break 1: amount received in `currency`.
 * Tie-break 2 (display only): name. Equal count AND equal amount share a rank (1,1,3).
 * `people` = [{ userId, name, ... }] (everyone who should appear even with zero closings).
 * Employees that appear in closings but not in `people` (e.g. deactivated) are still ranked.
 */
export function leaderboard(closings, people, monthKey, currency) {
  const month = inMonth(counted(closings), monthKey);
  const byId = new Map(people.map((p) => [p.userId, p]));
  const ids = new Set([...people.map((p) => p.userId), ...month.map((c) => c.employeeId)]);
  const rows = [...ids].map((id) => {
    const mine = byEmployee(month, id);
    const s = summarize(mine);
    return {
      employeeId: id,
      employee: byId.get(id) || { userId: id, name: 'Former employee' },
      count: s.count,
      amounts: s.amounts,
      amount: s.amounts[currency] || 0,
    };
  });
  rows.sort((a, b) => b.count - a.count || b.amount - a.amount || String(a.employee.name).localeCompare(String(b.employee.name)));
  let rank = 0;
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (!prev || prev.count !== r.count || prev.amount !== r.amount) rank = i + 1;
    r.rank = rank;
    r.isTop = r.count > 0 && rank === 1;
  });
  return rows;
}

/** Rank of one employee in a given month (null when they had no closings that month). */
export function rankInMonth(closings, people, employeeId, monthKey, currency) {
  const row = leaderboard(closings, people, monthKey, currency).find((r) => r.employeeId === employeeId);
  return row && row.count > 0 ? row.rank : null;
}

/** [{ key, count, amounts, rank }] newest first, only months in which the employee closed something. */
export function monthlyHistory(closings, people, employeeId, currency) {
  const mine = byEmployee(counted(closings), employeeId);
  const keys = [...new Set(mine.map((c) => monthOf(c.closedAt)))].sort().reverse();
  return keys.map((key) => {
    const s = summarize(inMonth(mine, key));
    return { key, count: s.count, amounts: s.amounts, rank: rankInMonth(closings, people, employeeId, key, currency) };
  });
}

/** Closings per month for the last n months (including empty ones), for charts. */
export function countsPerMonth(closings, n = 6, now = new Date()) {
  const cur = currentMonthKey(now);
  const list = counted(closings);
  return Array.from({ length: n }, (_, i) => {
    const key = addMonths(cur, -(n - 1 - i));
    const m = inMonth(list, key);
    return { key, count: m.length, amounts: sumByCurrency(m) };
  });
}

/* ---------- announcements ---------- */

export const announcementCutoff = (now = new Date(), days = ANNOUNCEMENT_DAYS) => new Date(now.getTime() - days * 86400000).toISOString();

/** Announcements are simply the newest counted closings inside the retention window. */
export function toAnnouncements(closings, now = new Date(), days = ANNOUNCEMENT_DAYS) {
  const cutoff = announcementCutoff(now, days);
  const seen = new Set();
  return counted(closings)
    .filter((c) => (c.createdAt || '') >= cutoff)
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/* ---------- row mapping (the ONLY place that knows Appwrite's $-field names) ---------- */

export function fromRow(r) {
  return {
    id: r.$id ?? r.id,
    employeeId: r.employeeId,
    clientName: r.clientName,
    company: r.company ?? null,
    serviceId: r.serviceId ?? null,
    amountReceived: Number(r.amountReceived) || 0,
    currency: r.currency,
    closedAt: r.closedAt,
    voidedAt: r.voidedAt ?? null,
    createdAt: r.$createdAt ?? r.createdAt,
  };
}

/** Deal value of a closing: stored only for partial payments, otherwise equal to the amount received. */
export const dealValueOf = (closing, priv) => (priv?.dealValue > closing.amountReceived ? priv.dealValue : closing.amountReceived);
export const outstandingOf = (closing, priv) => round2(Math.max(0, dealValueOf(closing, priv) - closing.amountReceived));
