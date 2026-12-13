import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSmartAlerts } from './smartAlerts.js';

const now = new Date('2026-12-10T12:00:00+05:00');
const client = { $id: 'client-1', name: 'Client A' };
const service = (overrides = {}) => ({
  $id: 'service-1', clientId: client.$id, serviceName: 'Website Development',
  paymentType: 'one_time', price: 500, currency: 'USD', status: 'active',
  nextPaymentDue: '2026-12-13T12:00:00.000Z', endDate: null,
  ...overrides,
});
const payment = (overrides = {}) => ({
  $id: 'payment-1', clientId: client.$id, clientServiceId: 'service-1',
  amount: 100, currency: 'USD', paidAt: '2026-12-09T12:00:00.000Z',
  paymentType: 'installment', status: 'received', ...overrides,
});
const build = (services, payments = []) => buildSmartAlerts({ clients: [client], services, payments }, now);

 test('payment due in seven days creates an upcoming alert', () => {
  const alerts = build([service({ nextPaymentDue: '2026-12-17' })]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].type, 'upcoming_payment');
  assert.equal(alerts[0].daysRemaining, 7);
});

test('payment due in three days creates an upcoming alert with remaining amount', () => {
  const alerts = build([service()], [payment({ amount: 125 })]);
  assert.equal(alerts[0].daysRemaining, 3);
  assert.equal(alerts[0].outstanding, 375);
});

test('payment due today is clearly categorized as due today', () => {
  const alerts = build([service({ nextPaymentDue: '2026-12-10' })]);
  assert.equal(alerts[0].type, 'due_today');
  assert.equal(alerts[0].daysRemaining, 0);
});

test('past payment due date creates an overdue alert with days overdue', () => {
  const alerts = build([service({ nextPaymentDue: '2026-12-07' })]);
  assert.equal(alerts[0].type, 'overdue');
  assert.equal(alerts[0].daysOverdue, 3);
});

test('partially paid service uses serviceFinancials outstanding balance', () => {
  const alerts = build([service()], [payment({ amount: 125 })]);
  assert.equal(alerts[0].outstanding, 375);
});

test('fully paid service does not create a payment reminder', () => {
  const alerts = build([service()], [payment({ amount: 500 })]);
  assert.equal(alerts.length, 0);
});

test('cancelled service creates neither payment nor ending reminders', () => {
  const alerts = build([service({ status: 'cancelled', endDate: '2026-12-12' })]);
  assert.deepEqual(alerts, []);
});

test('active recurring service ending within seven days creates an ending reminder', () => {
  const alerts = build([service({
    paymentType: 'monthly_recurring', price: 100, nextPaymentDue: null, endDate: '2026-12-17',
  })]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].type, 'service_ending');
  assert.equal(alerts[0].daysRemaining, 7);
});

test('service with no end date does not invent an ending reminder', () => {
  const alerts = build([service({ nextPaymentDue: null, endDate: null })]);
  assert.deepEqual(alerts, []);
});

test('service due exactly eight days ahead is not an alert', () => {
  const alerts = build([service({ nextPaymentDue: '2026-12-18' })]);
  assert.deepEqual(alerts, []);
});

test('a payment recorded after an alert calculation removes the now-paid alert on recalculation', () => {
  const before = build([service()], []);
  const after = build([service()], [payment({ amount: 500 })]);
  assert.equal(before.length, 1);
  assert.equal(after.length, 0);
});

test('pending, failed and refund rows do not inflate received balance', () => {
  const alerts = build([service()], [
    payment({ amount: 200, status: 'pending', $id: 'pending' }),
    payment({ amount: 200, status: 'failed', $id: 'failed' }),
    payment({ amount: 50, paymentType: 'refund', $id: 'refund' }),
  ]);
  assert.equal(alerts[0].outstanding, 550);
});

test('refunds are deducted from service receipts through existing finance rules', () => {
  const alerts = build([service()], [payment({ amount: 200 }), payment({ amount: 50, paymentType: 'refund', $id: 'refund' })]);
  assert.equal(alerts[0].outstanding, 350);
});

test('interprets timestamp due dates using the Asia/Karachi calendar day', () => {
  const dueAtKarachiMidnight = build([service({ nextPaymentDue: '2026-12-10T19:00:00.000Z' })]);
  assert.equal(dueAtKarachiMidnight[0].type, 'upcoming_payment');
  assert.equal(dueAtKarachiMidnight[0].daysRemaining, 1);
});

test('service ending reminders only appear for active services within seven days', () => {
  const alerts = build([
    service({ $id: 'on-hold', status: 'on_hold', nextPaymentDue: null, endDate: '2026-12-12' }),
    service({ $id: 'too-late', nextPaymentDue: null, endDate: '2026-12-18' }),
  ]);
  assert.deepEqual(alerts, []);
});
