/**
 * Expense tracker logic (pure: no React, no Appwrite). Same rules as the rest of the CRM:
 *  - amounts are numbers rounded to cents, currencies are NEVER added together;
 *  - `spentAt` is a calendar day stored at T12:00:00.000Z so the month is `slice(0, 7)` in every time zone;
 *  - profit is derived (received payments minus expenses), never stored.
 */
import { monthKeyOf, signed } from './finance.js';
import { addMonths, currentMonthKey, monthOf, toClosedAt, todayYmd } from './closings.js';

export const EXPENSE_CURRENCIES = ['USD', 'GBP', 'EUR', 'PKR', 'AED', 'CAD', 'AUD'];

export const EXPENSE_CATEGORIES = [
  ['software', 'Software & subscriptions'],
  ['marketing', 'Marketing & ads'],
  ['salaries', 'Salaries & payroll'],
  ['contractors', 'Contractors & freelancers'],
  ['tools', 'Tools & equipment'],
  ['hosting', 'Hosting & domains'],
  ['office', 'Office & utilities'],
  ['fees', 'Fees & taxes'],
  ['travel', 'Travel'],
  ['other', 'Other'],
];
export const EXPENSE_METHODS = [
  ['bank_transfer', 'Bank transfer'], ['card', 'Card'], ['paypal', 'PayPal'], ['wise', 'Wise'], ['stripe', 'Stripe'], ['cash', 'Cash'], ['other', 'Other'],
];

const CATEGORY_IDS = EXPENSE_CATEGORIES.map(([id]) => id);
const METHOD_IDS = EXPENSE_METHODS.map(([id]) => id);
export const categoryLabel = (id) => EXPENSE_CATEGORIES.find(([k]) => k === id)?.[1] || 'Other';
export const methodLabel = (id) => EXPENSE_METHODS.find(([k]) => k === id)?.[1] || '';

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const spentMonth = (e) => monthOf(e.spentAt);
export const spentDay = (e) => String(e.spentAt || '').slice(0, 10);

/**
 * Field-by-field validation (same rules and messages as parseExpenseForm, in form order).
 * Returns `{ field: message }`; empty when the form is valid.
 */
export function expenseFieldErrors(v, now = new Date()) {
  const errors = {};
  const title = String(v.title || '').trim();
  if (!title) errors.title = 'Enter what the expense was for.';
  else if (title.length > 160) errors.title = 'Keep the title under 160 characters.';

  const rawAmount = String(v.amount ?? '').trim();
  const amount = round2(rawAmount.replace(/,/g, ''));
  if (/^\d+,\d{1,2}$/.test(rawAmount)) errors.amount = 'Use a dot for decimals (for example 12.50), not a comma.';
  else if (!Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter an amount greater than zero.';
  else if (amount > 1_000_000_000) errors.amount = 'That amount looks too large. Check for extra digits.';

  const currency = String(v.currency || '').toUpperCase();
  if (!EXPENSE_CURRENCIES.includes(currency)) errors.currency = 'Choose a currency.';
  if (!CATEGORY_IDS.includes(v.category || 'other')) errors.category = 'Choose a category.';

  const day = String(v.spentAt || '').slice(0, 10);
  const parsed = new Date(`${day}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) errors.spentAt = 'Choose the date the money was spent.';
  else if (day > new Date(now.getTime() + 36 * 3600 * 1000).toISOString().slice(0, 10)) errors.spentAt = 'The date cannot be in the future.';

  if (String(v.vendor || '').trim().length > 120) errors.vendor = 'Keep the vendor name under 120 characters.';
  if (String(v.notes || '').trim().length > 500) errors.notes = 'Keep notes under 500 characters.';
  return errors;
}

/**
 * Validate a form and return the row to store. Throws an Error with a plain message for the user.
 * `now` is only used for the "not in the future" check.
 */
export function parseExpenseForm(v, now = new Date()) {
  const first = Object.values(expenseFieldErrors(v, now))[0];
  if (first) throw new Error(first);
  const title = String(v.title || '').trim();
  const amount = round2(String(v.amount ?? '').replace(/,/g, ''));
  const currency = String(v.currency || '').toUpperCase();
  const category = v.category || 'other';
  const day = String(v.spentAt || '').slice(0, 10);
  const vendor = String(v.vendor || '').trim();
  const notes = String(v.notes || '').trim();
  const method = v.method && METHOD_IDS.includes(v.method) ? v.method : null;
  return { title, amount, currency, category, spentAt: toClosedAt(day), vendor: vendor || null, method, notes: notes || null };
}

export const currenciesOfExpenses = (expenses) => [...new Set(expenses.map((e) => e.currency).filter(Boolean))];

/** Sum in ONE currency, optionally for one month key ('YYYY-MM'). */
export function totalSpent(expenses, currency, month = null) {
  return round2(expenses.reduce((s, e) => (e.currency === currency && (!month || spentMonth(e) === month) ? s + (Number(e.amount) || 0) : s), 0));
}

/** [{ category, label, total, count, share }] for one currency/month, biggest first. */
export function byCategory(expenses, currency, month = null) {
  const map = new Map();
  expenses.forEach((e) => {
    if (e.currency !== currency || (month && spentMonth(e) !== month)) return;
    const id = CATEGORY_IDS.includes(e.category) ? e.category : 'other';
    const slot = map.get(id) || { category: id, label: categoryLabel(id), total: 0, count: 0 };
    slot.total += Number(e.amount) || 0;
    slot.count += 1;
    map.set(id, slot);
  });
  const rows = [...map.values()].map((r) => ({ ...r, total: round2(r.total) })).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
  const sum = rows.reduce((s, r) => s + r.total, 0);
  return rows.map((r) => ({ ...r, share: sum > 0 ? r.total / sum : 0 }));
}

/** Net money received by calendar month in one currency (refunds subtract, pending/failed never count). */
export function revenueByMonth(payments, currency) {
  const out = {};
  payments.forEach((p) => {
    if (p.currency !== currency) return;
    const v = signed(p);
    if (!v) return;
    const k = monthKeyOf(p.paidAt);
    out[k] = (out[k] || 0) + v;
  });
  return out;
}

/** Last `n` months (oldest first) of revenue, expenses and profit in one currency. */
export function monthlyProfit(expenses, payments, currency, n = 6, now = new Date()) {
  const cur = currentMonthKey(now);
  const rev = revenueByMonth(payments, currency);
  const rows = [];
  for (let i = n - 1; i >= 0; i--) {
    const month = addMonths(cur, -i);
    const revenue = round2(rev[month] || 0);
    const spent = totalSpent(expenses, currency, month);
    rows.push({ month, revenue, expenses: spent, profit: round2(revenue - spent) });
  }
  return rows;
}

/** Profit for a single month. */
export function profitForMonth(expenses, payments, currency, month) {
  const revenue = round2(revenueByMonth(payments, currency)[month] || 0);
  const spent = totalSpent(expenses, currency, month);
  return { revenue, expenses: spent, profit: round2(revenue - spent), margin: revenue > 0 ? (revenue - spent) / revenue : null };
}

/** Months from the earliest expense to the current month, newest first (always includes the current month). */
export function expenseMonths(expenses, now = new Date()) {
  const cur = currentMonthKey(now);
  let first = cur;
  expenses.forEach((e) => { const k = spentMonth(e); if (k && k < first) first = k; });
  const out = [];
  for (let k = cur, guard = 0; k >= first && guard < 600; k = addMonths(k, -1), guard++) out.push(k);
  return out;
}

/** Case-insensitive search over title, vendor and notes, plus optional category/month filters. */
export function filterExpenses(expenses, { q = '', category = '', month = '', currency = '' } = {}) {
  const needle = q.trim().toLowerCase();
  return expenses.filter((e) => {
    if (category && e.category !== category) return false;
    if (month && spentMonth(e) !== month) return false;
    if (currency && e.currency !== currency) return false;
    if (!needle) return true;
    return [e.title, e.vendor, e.notes, categoryLabel(e.category)].some((x) => String(x || '').toLowerCase().includes(needle));
  });
}

export const newestFirst = (a, b) => (String(b.spentAt).localeCompare(String(a.spentAt)) || String(b.$createdAt || '').localeCompare(String(a.$createdAt || '')));

export const emptyExpenseForm = (currency = 'USD', now = new Date()) => ({
  title: '', amount: '', currency, category: 'software', spentAt: todayYmd(now), vendor: '', method: '', notes: '',
});
export const expenseToForm = (e) => ({
  title: e.title || '', amount: String(e.amount ?? ''), currency: e.currency || 'USD', category: e.category || 'other',
  spentAt: String(e.spentAt || '').slice(0, 10), vendor: e.vendor || '', method: e.method || '', notes: e.notes || '',
});

/**
 * Headline numbers for one currency: all-time total, this month, last month (+ change) and the
 * average per month over the months from the first expense to now (the current month counts in full).
 */
export function expenseTotals(expenses, currency, now = new Date()) {
  const cur = currentMonthKey(now);
  const prev = addMonths(cur, -1);
  const own = expenses.filter((e) => e.currency === currency);
  const total = totalSpent(expenses, currency);
  let first = cur;
  own.forEach((e) => { const k = spentMonth(e); if (k && k < first) first = k; });
  const span = own.length ? (Number(cur.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + (Number(cur.slice(5, 7)) - Number(first.slice(5, 7))) + 1 : 0;
  const thisMonth = totalSpent(expenses, currency, cur);
  const lastMonth = totalSpent(expenses, currency, prev);
  return {
    total, count: own.length, firstMonth: own.length ? first : null, months: span, average: span ? round2(total / span) : 0,
    thisMonth, lastMonth, delta: lastMonth > 0 ? (thisMonth - lastMonth) / lastMonth : null,
  };
}

/** Received minus spent across ALL time in one currency. */
export function profitAllTime(expenses, payments, currency) {
  const revenue = round2(Object.values(revenueByMonth(payments, currency)).reduce((s, n) => s + n, 0));
  const spent = totalSpent(expenses, currency);
  return { revenue, expenses: spent, profit: round2(revenue - spent), margin: revenue > 0 ? (revenue - spent) / revenue : null };
}

/** Spent per currency, never converted: [[currency, total]] biggest first. */
export function totalsByCurrency(expenses) {
  return currenciesOfExpenses(expenses).map((c) => [c, totalSpent(expenses, c)]).sort((a, b) => b[1] - a[1]);
}
