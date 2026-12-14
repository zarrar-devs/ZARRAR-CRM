import test from 'node:test';
import assert from 'node:assert/strict';
import { ordinal, rankEntries, rankMap, tieBreakCurrency } from './ranks.js';

const c = (id, emp, amount, ymd = '2026-12-05', extra = {}) => ({ id, employeeId: emp, amountReceived: amount, currency: 'USD', closedAt: `${ymd}T12:00:00.000Z`, voidedAt: null, ...extra });

test('ranks by closings then by amount; ties share a rank', () => {
  const list = [c(1, 'a', 100), c(2, 'a', 100), c(3, 'b', 500), c(4, 'b', 100), c(5, 'c', 50), c(6, 'd', 50)];
  const out = rankEntries(list, '2026-12');
  assert.deepEqual(out.map((r) => [r.employeeId, r.rank, r.count]), [['b', 1, 2], ['a', 2, 2], ['c', 3, 1], ['d', 3, 1]]);
});

test('only the requested month counts, voided closings are ignored, zero-closing people are unranked', () => {
  const list = [c(1, 'a', 100, '2026-11-30'), c(2, 'b', 100, '2026-12-01'), c(3, 'c', 999, '2026-12-02', { voidedAt: '2026-12-03T00:00:00Z' })];
  const map = rankMap(list, '2026-12', [{ userId: 'z', name: 'Zed' }]);
  assert.deepEqual([...map.keys()], ['b']);
  assert.equal(map.get('b').rank, 1);
  assert.equal(map.has('z'), false);
  assert.equal(rankEntries([], '2026-12').length, 0);
});

test('tie-break currency is the most used one in the month', () => {
  assert.equal(tieBreakCurrency([], '2026-12'), 'USD');
  assert.equal(tieBreakCurrency([c(1, 'a', 1, '2026-12-01', { currency: 'PKR' }), c(2, 'b', 1, '2026-12-01', { currency: 'PKR' }), c(3, 'c', 1)], '2026-12'), 'PKR');
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']);
});
