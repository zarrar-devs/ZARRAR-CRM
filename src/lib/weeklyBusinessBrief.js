import { serviceFinancials, signed } from './finance.js';
import { addCalendarDays, businessDateKey, businessDateKeyOf, businessMidnightUtc, mondayOfBusinessWeek } from './businessDates.js';

const EPSILON = 0.005;

function paymentsByService(payments = []) {
  const grouped = new Map();
  payments.forEach((payment) => {
    if (!payment.clientServiceId) return;
    const rows = grouped.get(payment.clientServiceId) || [];
    rows.push(payment);
    grouped.set(payment.clientServiceId, rows);
  });
  return grouped;
}

/**
 * Calculate this week's figures in Asia/Karachi, Monday 00:00 through `now`.
 * Due collections include all dates in the current Monday–Sunday week.
 */
export function buildWeeklyBusinessBrief({ services = [], payments = [] } = {}, now = new Date()) {
  const todayKey = businessDateKey(now);
  if (!todayKey) return { weekStart: null, weekEnd: null, netReceivedByCurrency: {}, incomingPaymentCount: 0, dueByCurrency: {} };

  const weekStart = mondayOfBusinessWeek(todayKey);
  const weekEnd = addCalendarDays(weekStart, 6);
  const weekStartUtc = businessMidnightUtc(weekStart);
  const nowDate = now instanceof Date ? now : new Date(now);
  const netReceivedByCurrency = {};
  let incomingPaymentCount = 0;

  payments.forEach((payment) => {
    if (payment.status !== 'received' || !payment.paidAt) return;
    const paidAt = new Date(payment.paidAt);
    if (Number.isNaN(paidAt.getTime()) || paidAt < weekStartUtc || paidAt > nowDate) return;
    const currency = payment.currency || 'Unknown';
    netReceivedByCurrency[currency] = (netReceivedByCurrency[currency] || 0) + signed(payment);
    if (payment.paymentType !== 'refund') incomingPaymentCount += 1;
  });

  const groupedPayments = paymentsByService(payments);
  const dueByCurrency = {};
  services.forEach((service) => {
    if (!service || service.status === 'cancelled' || !service.nextPaymentDue) return;
    const dueDate = businessDateKeyOf(service.nextPaymentDue);
    if (!dueDate || dueDate < weekStart || dueDate > weekEnd) return;
    const financials = serviceFinancials(service, groupedPayments.get(service.$id) || [], nowDate);
    if (financials.outstanding <= EPSILON) return;
    const currency = service.currency || 'Unknown';
    dueByCurrency[currency] = (dueByCurrency[currency] || 0) + financials.outstanding;
  });

  return { weekStart, weekEnd: todayKey, calendarWeekEnd: weekEnd, netReceivedByCurrency, incomingPaymentCount, dueByCurrency };
}
