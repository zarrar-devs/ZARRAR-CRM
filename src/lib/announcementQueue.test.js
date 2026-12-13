import test from 'node:test';
import assert from 'node:assert/strict';
import { findNewClosingAnnouncements, mergeClosingAnnouncementQueue, removeSeenClosingAnnouncements } from './announcementQueue.js';

const row = (id, createdAt, employeeId = 'employee-2') => ({ id, createdAt, employeeId });

test('first load queues only unseen closings newer than the read marker', () => {
  const rows = [row('new', '2026-12-10T12:00:00.000Z'), row('old', '2026-12-08T12:00:00.000Z'), row('mine', '2026-12-10T13:00:00.000Z', 'me')];
  assert.deepEqual(findNewClosingAnnouncements({ items: rows, knownIds: null, seenAt: '2026-12-09T00:00:00.000Z', userId: 'me', initialLoad: true }).map((x) => x.id), ['new']);
});

test('first load without a read marker does not replay historical announcements', () => {
  const rows = [row('a', '2026-12-10T12:00:00.000Z')];
  assert.deepEqual(findNewClosingAnnouncements({ items: rows, userId: 'me', initialLoad: true }), []);
});

test('subsequent fetch queues only unseen IDs and excludes own closings', () => {
  const rows = [row('known', '2026-12-10T10:00:00.000Z'), row('new', '2026-12-10T12:00:00.000Z'), row('mine', '2026-12-10T13:00:00.000Z', 'me')];
  assert.deepEqual(findNewClosingAnnouncements({ items: rows, knownIds: new Set(['known']), userId: 'me' }).map((x) => x.id), ['new']);
});

test('queue merge removes duplicate IDs and preserves chronological order', () => {
  const merged = mergeClosingAnnouncementQueue([row('b', '2026-12-10T12:00:00.000Z')], [row('a', '2026-12-10T11:00:00.000Z'), row('b', '2026-12-10T12:00:00.000Z')]);
  assert.deepEqual(merged.map((x) => x.id), ['a', 'b']);
});

test('queue is bounded and marking announcements seen clears acknowledged items', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(String(i), `2026-12-10T${String(i).padStart(2, '0')}:00:00.000Z`));
  const merged = mergeClosingAnnouncementQueue([], rows, 4);
  assert.deepEqual(merged.map((x) => x.id), ['6', '7', '8', '9']);
  assert.deepEqual(removeSeenClosingAnnouncements(merged, '2026-12-10T08:00:00.000Z').map((x) => x.id), ['9']);
});
