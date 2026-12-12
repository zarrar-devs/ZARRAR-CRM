import test from 'node:test';
import assert from 'node:assert/strict';
import {
  averageDeal, availableMonths, closedDate, countsPerMonth, currenciesOf, dealValueOf, fromRow, leaderboard, monthBounds, monthlyHistory,
  monthLong, monthOf, outstandingOf, rankInMonth, summarize, sumByCurrency, toAnnouncements, toClosedAt, todayYmd,
} from './closings.js';
import { avatarFor, AVATAR_COMBINATIONS } from './avatar.js';

const mk = (id, employeeId, ymd, amount, extra = {}) => ({
  id, employeeId, clientName: `Client ${id}`, company: null, serviceId: null, amountReceived: amount, currency: 'USD',
  closedAt: toClosedAt(ymd), voidedAt: null, createdAt: `${ymd}T10:00:00.000Z`, ...extra,
});
const people = [
  { userId: 'a', name: 'Ayesha' }, { userId: 'b', name: 'Bilal' }, { userId: 'c', name: 'Chen' },
];

test('closing date is a calendar date: month never shifts with time zone', () => {
  assert.equal(toClosedAt('2026-12-31'), '2026-12-31T12:00:00.000Z');
  assert.equal(monthOf(toClosedAt('2026-12-31')), '2026-12');
  assert.equal(monthOf(toClosedAt('2027-01-01')), '2027-01');
  assert.equal(closedDate(toClosedAt('2026-12-09')), '09 Dec 2026');
  assert.deepEqual(monthBounds('2026-12'), ['2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z']);
  assert.equal(monthLong('2026-11'), 'November 2026');
  assert.equal(todayYmd(new Date(2026, 11, 9, 23, 59)), '2026-12-09');
});

test('voided closings are kept but never counted', () => {
  const list = [mk(1, 'a', '2026-12-01', 100), mk(2, 'a', '2026-12-02', 900, { voidedAt: '2026-12-03T00:00:00.000Z' })];
  assert.deepEqual(summarize(list).amounts, { USD: 100 });
  assert.equal(summarize(list).count, 1);
  assert.equal(leaderboard(list, people, '2026-12', 'USD')[0].count, 1);
});

test('currencies are never added together', () => {
  const list = [mk(1, 'a', '2026-12-01', 100), mk(2, 'a', '2026-12-02', 5000, { currency: 'PKR' }), mk(3, 'a', '2026-12-03', 50.25)];
  assert.deepEqual(sumByCurrency(list), { USD: 150.25, PKR: 5000 });
  assert.deepEqual(currenciesOf(list), ['USD', 'PKR']);
});

test('float sums stay exact to the cent', () => {
  const list = [mk(1, 'a', '2026-12-01', 0.1), mk(2, 'a', '2026-12-01', 0.2), mk(3, 'a', '2026-12-01', 0.3)];
  assert.equal(sumByCurrency(list).USD, 0.6);
});

test('leaderboard: count first, amount breaks ties, equal both share a rank', () => {
  const list = [
    mk(1, 'a', '2026-12-01', 100), mk(2, 'a', '2026-12-02', 100),     // a: 2 closings, 200
    mk(3, 'b', '2026-12-01', 500), mk(4, 'b', '2026-12-02', 500),     // b: 2 closings, 1000  (beats a on amount)
    mk(5, 'c', '2026-12-05', 99999),                                  // c: 1 closing, huge amount (count wins over amount)
    mk(6, 'a', '2026-11-30', 7777),                                   // other month, ignored
  ];
  const lb = leaderboard(list, people, '2026-12', 'USD');
  assert.deepEqual(lb.map((r) => [r.employee.name, r.rank, r.count, r.amount]), [['Bilal', 1, 2, 1000], ['Ayesha', 2, 2, 200], ['Chen', 3, 1, 99999]]);
  assert.equal(lb[0].isTop, true);
  assert.equal(lb[1].isTop, false);

  const tie = leaderboard([mk(1, 'a', '2026-12-01', 100), mk(2, 'b', '2026-12-01', 100)], people, '2026-12', 'USD');
  assert.deepEqual(tie.map((r) => [r.employee.name, r.rank, r.isTop]), [['Ayesha', 1, true], ['Bilal', 1, true], ['Chen', 3, false]]);
});

test('nobody is "top performer" in a month with no closings', () => {
  const lb = leaderboard([], people, '2026-12', 'USD');
  assert.equal(lb.every((r) => !r.isTop && r.count === 0), true);
  assert.equal(rankInMonth([], people, 'a', '2026-12', 'USD'), null);
});

test('employees missing from the people list still rank (e.g. deactivated)', () => {
  const lb = leaderboard([mk(1, 'ghost', '2026-12-01', 10)], people, '2026-12', 'USD');
  assert.equal(lb[0].employee.name, 'Former employee');
  assert.equal(lb[0].rank, 1);
});

test('history stays accurate after a correction: only the corrected month changes', () => {
  const before = [mk(1, 'a', '2026-10-05', 100), mk(2, 'a', '2026-11-05', 200), mk(3, 'b', '2026-11-06', 300)];
  assert.equal(rankInMonth(before, people, 'a', '2026-11', 'USD'), 2);
  // admin corrects closing 2 from 200 to 400 and moves closing 1 to November
  const after = before.map((c) => (c.id === 2 ? { ...c, amountReceived: 400 } : c.id === 1 ? { ...c, closedAt: toClosedAt('2026-11-02') } : c));
  assert.equal(rankInMonth(after, people, 'a', '2026-11', 'USD'), 1);
  assert.equal(summarize(after.filter((c) => monthOf(c.closedAt) === '2026-10')).count, 0);
  const h = monthlyHistory(after, people, 'a', 'USD');
  assert.deepEqual(h.map((x) => [x.key, x.count, x.amounts.USD, x.rank]), [['2026-11', 2, 500, 1]]);
});

test('available months run from the first closing to now, newest first, and always include now', () => {
  const now = new Date(2026, 11, 9);
  assert.deepEqual(availableMonths([], now), ['2026-12']);
  assert.deepEqual(availableMonths([mk(1, 'a', '2026-10-05', 1)], now), ['2026-12', '2026-11', '2026-10']);
});

test('countsPerMonth fills empty months', () => {
  const r = countsPerMonth([mk(1, 'a', '2026-12-05', 1), mk(2, 'a', '2026-10-05', 1)], 3, new Date(2026, 11, 9));
  assert.deepEqual(r.map((x) => [x.key, x.count]), [['2026-10', 1], ['2026-11', 0], ['2026-12', 1]]);
});

test('announcements: 90-day window, voided hidden, each closing once, newest first', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');
  const list = [
    mk(1, 'a', '2026-12-08', 10), mk(2, 'b', '2026-12-09', 20),
    mk(3, 'a', '2026-06-01', 30),                                       // older than 90 days
    mk(4, 'a', '2026-12-09', 40, { voidedAt: '2026-12-09T13:00:00.000Z' }),
    mk(2, 'b', '2026-12-09', 20),                                       // same closing delivered twice (retry/refresh)
  ];
  assert.deepEqual(toAnnouncements(list, now).map((c) => c.id), [2, 1]);
});

test('an old closing entered today still announces today (retention uses submission time)', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');
  const late = mk(9, 'a', '2026-08-01', 10, { createdAt: '2026-12-09T09:00:00.000Z' });
  assert.deepEqual(toAnnouncements([late], now).map((c) => c.id), [9]);
});

test('deal value only exists for partial payments; outstanding is never negative', () => {
  const c = mk(1, 'a', '2026-12-01', 300);
  assert.equal(dealValueOf(c, null), 300);
  assert.equal(dealValueOf(c, { dealValue: 1000 }), 1000);
  assert.equal(outstandingOf(c, { dealValue: 1000 }), 700);
  assert.equal(dealValueOf(c, { dealValue: 100 }), 300);
  assert.equal(outstandingOf(c, null), 0);
});

test('fromRow maps Appwrite fields and tolerates missing optionals', () => {
  const c = fromRow({ $id: 'x', $createdAt: '2026-12-09T00:00:00.000+00:00', employeeId: 'a', clientName: 'N', amountReceived: '12.5', currency: 'USD', closedAt: toClosedAt('2026-12-09') });
  assert.deepEqual([c.id, c.amountReceived, c.company, c.voidedAt, c.createdAt], ['x', 12.5, null, null, '2026-12-09T00:00:00.000+00:00']);
});

test('avatars are deterministic, valid and well spread', () => {
  assert.deepEqual(avatarFor('6b168a7b003523c5e524'), avatarFor('6b168a7b003523c5e524'));
  const ids = Array.from({ length: 200 }, (_, i) => `user_${i}_${(i * 7919).toString(16)}`);
  const emojis = new Set(ids.map((i) => avatarFor(i).emoji));
  assert.ok(emojis.size >= 20, `expected a wide spread of emojis, got ${emojis.size}`);
  const combos = new Set(ids.map((i) => `${avatarFor(i).emoji}${avatarFor(i).from}`));
  assert.ok(combos.size > 150, `expected mostly unique emoji+colour pairs, got ${combos.size}`);
  assert.ok(AVATAR_COMBINATIONS >= 300);
  assert.match(avatarFor(undefined).background, /^linear-gradient/);
});

test('average deal is per currency and ignores voided closings', () => {
  const list = [mk(1, 'a', '2026-12-01', 100), mk(2, 'a', '2026-12-02', 201), mk(3, 'a', '2026-12-02', 9999, { voidedAt: '2026-12-03T00:00:00.000Z' }), mk(4, 'a', '2026-12-02', 50000, { currency: 'PKR' })];
  assert.equal(averageDeal(list, 'USD'), 150.5);
  assert.equal(averageDeal(list, 'PKR'), 50000);
  assert.equal(averageDeal(list, 'EUR'), null);
});
