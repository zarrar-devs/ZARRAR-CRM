import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byCategory, expenseFieldErrors, expenseMonths, expenseToForm, expenseTotals, filterExpenses, monthlyProfit, parseExpenseForm, profitAllTime, profitForMonth, revenueByMonth, totalSpent, totalsByCurrency,
} from './expenses.js';

const NOW = new Date(2026, 11, 15, 10, 0, 0); // 15 Dec 2026, local
const ex = (id, ymd, amount, category = 'software', extra = {}) => ({ $id: id, title: `Item ${id}`, amount, currency: 'USD', category, spentAt: `${ymd}T12:00:00.000Z`, ...extra });
const pay = (id, ymd, amount, extra = {}) => ({ $id: id, amount, currency: 'USD', status: 'received', paymentType: 'initial', paidAt: new Date(`${ymd}T12:00:00`).toISOString(), ...extra });

test('form parsing normalises and stores the day at noon UTC', () => {
  const row = parseExpenseForm({ title: '  Figma  ', amount: '1,299.505', currency: 'usd', category: 'software', spentAt: '2026-12-10', vendor: ' Figma Inc ', method: 'card', notes: '' }, NOW);
  assert.deepEqual(row, { title: 'Figma', amount: 1299.51, currency: 'USD', category: 'software', spentAt: '2026-12-10T12:00:00.000Z', vendor: 'Figma Inc', method: 'card', notes: null });
});

test('form parsing rejects bad input with plain messages', () => {
  const ok = { title: 'x', amount: '5', currency: 'USD', category: 'other', spentAt: '2026-12-10' };
  assert.throws(() => parseExpenseForm({ ...ok, title: ' ' }, NOW), /what the expense was for/);
  assert.throws(() => parseExpenseForm({ ...ok, amount: '0' }, NOW), /greater than zero/);
  assert.throws(() => parseExpenseForm({ ...ok, amount: 'abc' }, NOW), /greater than zero/);
  assert.throws(() => parseExpenseForm({ ...ok, amount: '-4' }, NOW), /greater than zero/);
  assert.throws(() => parseExpenseForm({ ...ok, currency: 'XXX' }, NOW), /currency/);
  assert.throws(() => parseExpenseForm({ ...ok, category: 'weird' }, NOW), /category/);
  assert.throws(() => parseExpenseForm({ ...ok, spentAt: '' }, NOW), /date/);
  assert.throws(() => parseExpenseForm({ ...ok, spentAt: '2026-02-30' }, NOW), /date/);
  assert.throws(() => parseExpenseForm({ ...ok, spentAt: '2026-12-20' }, NOW), /future/);
  assert.equal(parseExpenseForm({ ...ok, method: 'bitcoin' }, NOW).method, null);
});

test('totals never mix currencies and respect the month', () => {
  const list = [ex('a', '2026-12-01', 100), ex('b', '2026-12-09', 50.25), ex('c', '2026-11-30', 70), ex('d', '2026-12-05', 9000, 'other', { currency: 'PKR' })];
  assert.equal(totalSpent(list, 'USD', '2026-12'), 150.25);
  assert.equal(totalSpent(list, 'USD'), 220.25);
  assert.equal(totalSpent(list, 'PKR', '2026-12'), 9000);
  assert.equal(totalSpent(list, 'GBP'), 0);
});

test('category breakdown is sorted and shares add up to 1', () => {
  const list = [ex('a', '2026-12-01', 100, 'software'), ex('b', '2026-12-02', 300, 'marketing'), ex('c', '2026-12-03', 100, 'software'), ex('d', '2026-11-03', 999, 'travel')];
  const rows = byCategory(list, 'USD', '2026-12');
  assert.deepEqual(rows.map((r) => [r.category, r.total, r.count]), [['marketing', 300, 1], ['software', 200, 2]]);
  assert.ok(Math.abs(rows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);
  assert.equal(byCategory(list, 'EUR', '2026-12').length, 0);
  assert.equal(byCategory([ex('z', '2026-12-01', 5, 'unknown_cat')], 'USD')[0].category, 'other');
});

test('revenue counts only received payments and subtracts refunds', () => {
  const list = [
    pay('1', '2026-12-02', 1000), pay('2', '2026-12-03', 400, { status: 'pending' }), pay('3', '2026-12-04', 100, { paymentType: 'refund' }),
    pay('4', '2026-11-20', 250), pay('5', '2026-12-05', 50, { status: 'failed' }), pay('6', '2026-12-06', 500, { currency: 'EUR' }),
  ];
  assert.deepEqual(revenueByMonth(list, 'USD'), { '2026-12': 900, '2026-11': 250 });
});

test('profit = received money minus expenses, per month', () => {
  const payments = [pay('1', '2026-12-02', 1000), pay('2', '2026-11-20', 250)];
  const expenses = [ex('a', '2026-12-01', 300), ex('b', '2026-11-05', 400)];
  assert.deepEqual(profitForMonth(expenses, payments, 'USD', '2026-12'), { revenue: 1000, expenses: 300, profit: 700, margin: 0.7 });
  const nov = profitForMonth(expenses, payments, 'USD', '2026-11');
  assert.equal(nov.profit, -150);
  assert.equal(profitForMonth([], [], 'USD', '2026-12').margin, null);
  const series = monthlyProfit(expenses, payments, 'USD', 3, NOW);
  assert.deepEqual(series.map((r) => r.month), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(series.map((r) => r.profit), [0, -150, 700]);
});

test('month list runs from the first expense to now, newest first', () => {
  assert.deepEqual(expenseMonths([], NOW), ['2026-12']);
  assert.deepEqual(expenseMonths([ex('a', '2026-10-03', 1)], NOW), ['2026-12', '2026-11', '2026-10']);
});

test('search and filters combine', () => {
  const list = [ex('a', '2026-12-01', 10, 'software', { title: 'Notion plan', vendor: 'Notion Labs' }), ex('b', '2026-11-01', 20, 'marketing', { title: 'Google Ads' })];
  assert.equal(filterExpenses(list, { q: 'notion' }).length, 1);
  assert.equal(filterExpenses(list, { q: 'MARKETING' }).length, 1, 'search also matches the category name');
  assert.equal(filterExpenses(list, { month: '2026-11' })[0].$id, 'b');
  assert.equal(filterExpenses(list, { category: 'software', month: '2026-11' }).length, 0);
});

test('editing round-trips through the form shape', () => {
  const stored = parseExpenseForm({ title: 'Hosting', amount: '12.5', currency: 'EUR', category: 'hosting', spentAt: '2026-12-02', vendor: 'Hetzner', method: 'card', notes: 'yearly' }, NOW);
  const form = expenseToForm(stored);
  assert.equal(form.spentAt, '2026-12-02');
  assert.deepEqual(parseExpenseForm(form, NOW), stored);
});

test('field errors are keyed by field and match the thrown messages', () => {
  const errors = expenseFieldErrors({ title: '', amount: '0', currency: 'USD', category: 'other', spentAt: '2026-12-10' }, NOW);
  assert.deepEqual(Object.keys(errors), ['title', 'amount']);
  assert.deepEqual(expenseFieldErrors({ title: 'x', amount: '5', currency: 'USD', category: 'other', spentAt: '2026-12-10' }, NOW), {});
});

test('a comma decimal like 12,50 is rejected instead of being read as 1250', () => {
  const ok = { title: 'x', currency: 'USD', category: 'other', spentAt: '2026-12-10' };
  assert.throws(() => parseExpenseForm({ ...ok, amount: '12,50' }, NOW), /dot for decimals/);
  assert.equal(parseExpenseForm({ ...ok, amount: '1,250' }, NOW).amount, 1250);
  assert.equal(parseExpenseForm({ ...ok, amount: '1,250.75' }, NOW).amount, 1250.75);
});

test('expense totals: all-time, this month, last month, change and monthly average', () => {
  const list = [ex('a', '2026-10-05', 300), ex('b', '2026-11-10', 100), ex('c', '2026-12-02', 150), ex('d', '2026-12-09', 50), ex('e', '2026-12-09', 999, 'other', { currency: 'EUR' })];
  const t = expenseTotals(list, 'USD', NOW);
  assert.equal(t.total, 600);
  assert.equal(t.count, 4);
  assert.equal(t.thisMonth, 200);
  assert.equal(t.lastMonth, 100);
  assert.equal(t.delta, 1);
  assert.equal(t.firstMonth, '2026-10');
  assert.equal(t.months, 3);
  assert.equal(t.average, 200);
  const none = expenseTotals([], 'USD', NOW);
  assert.deepEqual([none.total, none.average, none.months, none.delta, none.firstMonth], [0, 0, 0, null, null]);
});

test('profitAllTime and per-currency totals never mix currencies', () => {
  const list = [ex('a', '2026-11-10', 100), ex('b', '2026-12-02', 50), ex('c', '2026-12-09', 70, 'other', { currency: 'EUR' })];
  const payments = [pay('p1', '2026-11-12', 500), pay('p2', '2026-12-03', 200, { currency: 'EUR' })];
  assert.deepEqual(profitAllTime(list, payments, 'USD'), { revenue: 500, expenses: 150, profit: 350, margin: 0.7 });
  assert.deepEqual(totalsByCurrency(list), [['USD', 150], ['EUR', 70]]);
});
