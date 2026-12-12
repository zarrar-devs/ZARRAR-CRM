/**
 * All money logic lives here so the dashboard, client pages and reports agree.
 * Rules:
 *  - Revenue = payments with status "received" only (refunds subtract). Never contract value.
 *  - Contract value of a recurring service = price x billing periods (never the monthly fee alone).
 *  - Outstanding = max(0, contract value - received) per service.
 *  - Currencies are NEVER added together: every total is grouped per currency.
 */

export const CURRENCIES = ['USD', 'GBP', 'EUR', 'PKR', 'AED', 'CAD', 'AUD'];
export const isRecurring = (t) => t === 'monthly_recurring' || t === 'quarterly';

const monthsInclusive = (a, b) => (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) + 1;

/** How many billing periods the contract covers. */
export function periodsOf(cs, today = new Date()) {
  if (cs.paymentType === 'one_time' || cs.paymentType === 'milestone') return 1;
  if (cs.billingPeriods) return cs.billingPeriods;
  if (!cs.startDate) return 1;
  const step = cs.paymentType === 'quarterly' ? 3 : 1;
  const start = new Date(cs.startDate);
  if (cs.endDate) return Math.max(1, Math.ceil(monthsInclusive(start, new Date(cs.endDate)) / step));
  if (start > today) return 0; // open-ended and not started: nothing due yet
  return Math.max(1, Math.ceil(monthsInclusive(start, today) / step));
}

export const contractValueOf = (cs, today = new Date()) => (Number(cs.price) || 0) * periodsOf(cs, today);

/** Signed, counted amount of one payment (0 unless received; refunds negative). */
export const signed = (p) => {
  if (p.status !== 'received') return 0;
  const a = Number(p.amount) || 0;
  return p.paymentType === 'refund' ? -a : a;
};

export function serviceFinancials(cs, payments, today = new Date()) {
  const cancelled = cs.status === 'cancelled';
  const value = cancelled ? 0 : contractValueOf(cs, today);
  const received = payments.filter((p) => p.clientServiceId === cs.$id).reduce((s, p) => s + signed(p), 0);
  const outstanding = cancelled ? 0 : Math.max(0, value - received);
  const credit = cancelled ? 0 : Math.max(0, received - value);
  let status;
  if (cancelled) status = 'cancelled';
  else if (credit > 0.005 && received > 0) status = 'prepaid';
  else if (value > 0 && outstanding < 0.005) status = 'paid';
  else if (outstanding > 0.005 && cs.nextPaymentDue && new Date(cs.nextPaymentDue) < today) status = 'overdue';
  else if (received > 0.005) status = 'partial';
  else status = 'pending';
  return { value, received, outstanding, credit, status };
}

/** { USD: {contract, received, outstanding} } - contract/outstanding from services, received from payments. */
export function totalsByCurrency(services, payments, today = new Date()) {
  const out = {};
  const slot = (c) => (out[c] ??= { contract: 0, received: 0, outstanding: 0 });
  services.forEach((cs) => {
    const f = serviceFinancials(cs, payments, today);
    const s = slot(cs.currency);
    s.contract += f.value;
    s.outstanding += f.outstanding;
  });
  payments.forEach((p) => { slot(p.currency).received += signed(p); });
  return out;
}

/** Monthly recurring revenue at a date (quarterly contracts are divided by 3). */
export function mrrAt(services, at = new Date(), today = new Date()) {
  const out = {};
  services.forEach((cs) => {
    if (!isRecurring(cs.paymentType) || cs.status === 'cancelled' || !cs.startDate) return;
    if (new Date(cs.startDate) > at) return;
    if (cs.endDate && new Date(cs.endDate) < at) return;
    if (at >= today && cs.status !== 'active') return;
    const per = cs.paymentType === 'quarterly' ? cs.price / 3 : cs.price;
    out[cs.currency] = (out[cs.currency] || 0) + per;
  });
  return out;
}

export function getRange(preset, custom = {}, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const eod = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  switch (preset) {
    case 'last_month': return [new Date(y, m - 1, 1), eod(new Date(y, m, 0))];
    case 'last_3_months': return [new Date(y, m - 2, 1), eod(new Date(y, m + 1, 0))];
    case 'this_year': return [new Date(y, 0, 1), eod(new Date(y, 11, 31))];
    case 'last_year': return [new Date(y - 1, 0, 1), eod(new Date(y - 1, 11, 31))];
    case 'custom': return [
      custom.from ? new Date(`${custom.from}T00:00:00`) : new Date(2000, 0, 1),
      custom.to ? new Date(`${custom.to}T23:59:59`) : eod(now),
    ];
    case 'this_month':
    default: return [new Date(y, m, 1), eod(new Date(y, m + 1, 0))];
  }
}

export const RANGE_PRESETS = [
  ['this_month', 'This month'],
  ['last_month', 'Last month'],
  ['last_3_months', 'Last 3 months'],
  ['this_year', 'This year'],
  ['last_year', 'Last year'],
  ['custom', 'Custom range'],
];

export const inRange = (d, [s, e]) => {
  if (!d) return false;
  const x = new Date(d);
  return x >= s && x <= e;
};

export const monthKeyOf = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
};

/** Month keys covered by a range (capped to the most recent `cap` months). */
export function monthKeys([s, e], cap = 24) {
  const keys = [];
  const cur = new Date(s.getFullYear(), s.getMonth(), 1);
  const last = new Date(Math.min(e.getTime(), new Date(2100, 0, 1).getTime()));
  while (cur <= last && keys.length < 600) {
    keys.push(monthKeyOf(cur));
    cur.setMonth(cur.getMonth() + 1);
  }
  return keys.slice(-cap);
}

/** Net received amount in one currency, optionally limited to a range and/or a filter. */
export function netReceived(payments, currency, range = null, filter = null) {
  return payments.reduce((sum, p) => {
    if (p.currency !== currency) return sum;
    if (range && !inRange(p.paidAt, range)) return sum;
    if (filter && !filter(p)) return sum;
    return sum + signed(p);
  }, 0);
}

export const currenciesIn = (...lists) => {
  const set = new Set();
  lists.forEach((l) => l.forEach((r) => r.currency && set.add(r.currency)));
  return [...set];
};
