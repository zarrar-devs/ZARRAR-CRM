import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyBusinessBrief } from './weeklyBusinessBrief.js';
import { BUSINESS_TIME_ZONE, businessDateKey, mondayOfBusinessWeek } from './businessDates.js';

const now = new Date('2026-12-10T12:00:00+05:00');
const service = (overrides = {}) => ({
  $id: 'service-1', clientId: 'client-1', serviceName: 'Monthly Design',
  paymentType: 'one_time', price: 500, currency: 'USD', status: 'active',
  nextPaymentDue: '2026-12-13T12:00:00.000Z', ...overrides,
});
const payment = (overrides = {}) => ({
  $id: 'payment-1', clientId: 'client-1', clientServiceId: 'service-1',
  amount: 100, currency: 'USD', paidAt: '2026-12-09T12:00:00.000Z',
  paymentType: 'installment', status: 'received', ...overrides,
});

 test('uses the Monday week start in Asia/Karachi', () => {
  const brief = buildWeeklyBusinessBrief({}, now);
  assert.equal(BUSINESS_TIME_ZONE, 'Asia/Karachi');
  assert.equal(businessDateKey(now), '2026-12-10');
  assert.equal(mondayOfBusinessWeek('2026-12-10'), '2026-12-07');
  assert.equal(brief.weekStart, '2026-12-07');
  assert.equal(brief.weekEnd, '2026-12-10');
});

test('counts received payments dated in the current week so far', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [payment()] }, now);
  assert.equal(brief.incomingPaymentCount, 1);
  assert.equal(brief.netReceivedByCurrency.USD, 100);
});

test('payment from previous week is excluded', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [payment({ paidAt: '2026-12-06T18:59:59.999Z' })] }, now);
  assert.deepEqual(brief.netReceivedByCurrency, {});
  assert.equal(brief.incomingPaymentCount, 0);
});

test('pending and failed payments in current week are excluded', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [
    payment({ status: 'pending', $id: 'pending' }),
    payment({ status: 'failed', $id: 'failed' }),
  ] }, now);
  assert.deepEqual(brief.netReceivedByCurrency, {});
  assert.equal(brief.incomingPaymentCount, 0);
});

test('refund reduces net receipts but does not count as an incoming payment', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [
    payment({ amount: 300, $id: 'incoming' }),
    payment({ amount: 50, paymentType: 'refund', $id: 'refund' }),
  ] }, now);
  assert.equal(brief.netReceivedByCurrency.USD, 250);
  assert.equal(brief.incomingPaymentCount, 1);
});

test('keeps different currencies in separate totals', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [
    payment({ amount: 200, currency: 'USD', $id: 'usd' }),
    payment({ amount: 400, currency: 'GBP', $id: 'gbp' }),
  ] }, now);
  assert.deepEqual(brief.netReceivedByCurrency, { USD: 200, GBP: 400 });
});

test('honors Karachi Monday midnight exactly at the UTC week boundary', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [
    payment({ amount: 10, paidAt: '2026-12-06T18:59:59.999Z', $id: 'before' }),
    payment({ amount: 20, paidAt: '2026-12-06T19:00:00.000Z', $id: 'start' }),
  ] }, now);
  assert.equal(brief.netReceivedByCurrency.USD, 20);
  assert.equal(brief.incomingPaymentCount, 1);
});

test('payment after the as-of time is excluded even if it is in the current week', () => {
  const brief = buildWeeklyBusinessBrief({ payments: [payment({ paidAt: '2026-12-10T08:00:00.001Z' })] }, now);
  assert.deepEqual(brief.netReceivedByCurrency, {});
});

test('calculates outstanding due this calendar week using serviceFinancials', () => {
  const brief = buildWeeklyBusinessBrief({
    services: [service()],
    payments: [payment({ amount: 125 })],
  }, now);
  assert.equal(brief.dueByCurrency.USD, 375);
});

test('excludes fully paid and cancelled services from due-this-week totals', () => {
  const brief = buildWeeklyBusinessBrief({
    services: [service({ $id: 'paid' }), service({ $id: 'cancelled', status: 'cancelled', clientServiceId: 'cancelled' })],
    payments: [payment({ clientServiceId: 'paid', amount: 500, $id: 'paid-transaction' })],
  }, now);
  assert.deepEqual(brief.dueByCurrency, {});
});

test('includes multiple outstanding services separately by currency', () => {
  const brief = buildWeeklyBusinessBrief({
    services: [service(), service({ $id: 'service-2', currency: 'EUR', price: 700, nextPaymentDue: '2026-12-12' })],
  }, now);
  assert.equal(brief.dueByCurrency.USD, 500);
  assert.equal(brief.dueByCurrency.EUR, 700);
});

test('returns empty totals when there is no activity', () => {
  const brief = buildWeeklyBusinessBrief({}, now);
  assert.deepEqual(brief.netReceivedByCurrency, {});
  assert.equal(brief.incomingPaymentCount, 0);
  assert.deepEqual(brief.dueByCurrency, {});
});

test('includes the final Sunday second but does not cross into Monday of the next week', () => {
  const sundayNight = new Date('2026-12-13T23:59:59.999+05:00');
  const brief = buildWeeklyBusinessBrief({ payments: [
    payment({ amount: 40, paidAt: '2026-12-13T18:59:59.999Z', $id: 'sunday-last-second' }),
    payment({ amount: 60, paidAt: '2026-12-13T19:00:00.000Z', $id: 'monday-first-second' }),
  ] }, sundayNight);
  assert.equal(brief.weekStart, '2026-12-07');
  assert.equal(brief.netReceivedByCurrency.USD, 40);
  assert.equal(brief.incomingPaymentCount, 1);
});

test('due collections include Sunday and exclude the following Monday', () => {
  const brief = buildWeeklyBusinessBrief({
    services: [
      service({ nextPaymentDue: '2026-12-13' }),
      service({ $id: 'monday-service', nextPaymentDue: '2026-12-14', currency: 'GBP' }),
    ],
  }, now);
  assert.equal(brief.dueByCurrency.USD, 500);
  assert.equal(brief.dueByCurrency.GBP, undefined);
});
