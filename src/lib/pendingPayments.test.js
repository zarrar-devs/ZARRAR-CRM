import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPendingPaymentData } from './pendingPayments.js';
import { NAV, MANAGER_ROLES } from './roles.js';

const today = new Date('2026-12-10T12:00:00.000Z');
const client = { $id: 'client-1', name: 'Acme Client', company: 'Acme Ltd' };
const service = (extra = {}) => ({
  $id: 'service-1', clientId: client.$id, serviceName: 'Website development', paymentType: 'one_time',
  price: 1000, currency: 'USD', status: 'active', ...extra,
});
const payment = (extra = {}) => ({
  $id: 'payment-1', clientId: client.$id, clientServiceId: 'service-1', amount: 500, currency: 'USD',
  paidAt: '2026-12-01T12:00:00.000Z', paymentType: 'installment', status: 'received', ...extra,
});
const calculate = (services, payments = [], clients = [client]) => buildPendingPaymentData({ clients, services, payments }, today);

test('fully unpaid service shows full contract value as outstanding', () => {
  const result = calculate([service()]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].value, 1000);
  assert.equal(result.rows[0].received, 0);
  assert.equal(result.rows[0].outstanding, 1000);
  assert.equal(result.rows[0].paymentProgress, 0);
  assert.equal(result.rows[0].status, 'pending');
  assert.equal(result.summary.fullyUnpaidCount, 1);
});

test('50 percent received leaves 50 percent outstanding', () => {
  const result = calculate([service()], [payment({ amount: 500 })]);
  assert.equal(result.rows[0].received, 500);
  assert.equal(result.rows[0].outstanding, 500);
  assert.equal(result.rows[0].paymentProgress, 50);
  assert.equal(result.summary.partiallyPaidCount, 1);
  assert.deepEqual(result.summary.partiallyPaidOutstandingByCurrency, { USD: 500 });
});

test('multiple split payments are summed from received transactions only', () => {
  const result = calculate([service()], [
    payment({ $id: 'p1', amount: 250 }),
    payment({ $id: 'p2', amount: 150 }),
    payment({ $id: 'p3', amount: 100 }),
  ]);
  assert.equal(result.rows[0].received, 500);
  assert.equal(result.rows[0].outstanding, 500);
  assert.equal(result.rows[0].paymentProgress, 50);
});

test('fully paid service is excluded from outstanding rows', () => {
  const result = calculate([service()], [payment({ amount: 1000 })]);
  assert.equal(result.rows.length, 0);
  assert.deepEqual(result.summary.outstandingByCurrency, {});
  assert.equal(result.summary.fullyUnpaidCount, 0);
});

test('past nextPaymentDue with a balance is marked overdue', () => {
  const result = calculate([service({ nextPaymentDue: '2026-12-01T12:00:00.000Z' })]);
  assert.equal(result.rows[0].status, 'overdue');
  assert.equal(result.summary.overdueCount, 1);
});

test('pending transaction is visible but does not reduce or add to outstanding', () => {
  const result = calculate([service()], [payment({ status: 'pending', amount: 400 })]);
  assert.equal(result.rows[0].received, 0);
  assert.equal(result.rows[0].outstanding, 1000);
  assert.equal(result.rows[0].pendingTransactions.length, 1);
  assert.equal(result.summary.fullyUnpaidCount, 1);
});

test('failed transaction is visible but never counted as received', () => {
  const result = calculate([service()], [payment({ status: 'failed', amount: 600 })]);
  assert.equal(result.rows[0].received, 0);
  assert.equal(result.rows[0].outstanding, 1000);
  assert.equal(result.rows[0].failedTransactions.length, 1);
});

test('refunds reduce net received and increase the remaining balance', () => {
  const result = calculate([service()], [
    payment({ $id: 'received', amount: 1000 }),
    payment({ $id: 'refund', amount: 300, paymentType: 'refund' }),
  ]);
  assert.equal(result.rows[0].received, 700);
  assert.equal(result.rows[0].outstanding, 300);
  assert.equal(result.rows[0].paymentProgress, 70);
});

test('outstanding totals stay separate for each currency', () => {
  const result = calculate([
    service({ $id: 'usd', currency: 'USD', price: 500 }),
    service({ $id: 'eur', currency: 'EUR', price: 800 }),
  ]);
  assert.deepEqual(result.summary.outstandingByCurrency, { USD: 500, EUR: 800 });
  assert.deepEqual(result.currencies, ['EUR', 'USD']);
});

test('one-time and recurring contract values use the existing billing-period calculation', () => {
  const result = calculate([
    service({ $id: 'one-time', price: 450, paymentType: 'one_time' }),
    service({ $id: 'recurring', price: 100, paymentType: 'monthly_recurring', billingPeriods: 3 }),
  ]);
  const byId = Object.fromEntries(result.rows.map((row) => [row.$id, row]));
  assert.equal(byId['one-time'].value, 450);
  assert.equal(byId.recurring.value, 300);
  assert.equal(byId['one-time'].outstanding, 450);
  assert.equal(byId.recurring.outstanding, 300);
});

test('Pending Payments navigation is restricted to Owner and Admin roles', () => {
  const item = NAV.find((entry) => entry.to === '/pending-payments');
  assert.ok(item);
  assert.deepEqual(item.roles, MANAGER_ROLES);
  assert.equal(item.roles.includes('sales'), false);
  assert.equal(item.roles.includes('outreach'), false);
  assert.equal(item.roles.includes('developer'), false);
});
