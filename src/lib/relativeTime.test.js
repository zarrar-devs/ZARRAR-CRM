import test from 'node:test';
import assert from 'node:assert/strict';
import { relativeTime } from './relativeTime.js';

const NOW = new Date('2026-12-11T12:00:00.000Z').getTime();

test('relative time labels just-arrived notifications clearly', () => {
  assert.equal(relativeTime(NOW - 20000, NOW), 'Just now');
});

test('relative time uses minutes and hours for recent notifications', () => {
  assert.equal(relativeTime(NOW - 12 * 60000, NOW), '12m ago');
  assert.equal(relativeTime(NOW - 3 * 60 * 60000, NOW), '3h ago');
});

test('relative time uses days then a local date for older notifications', () => {
  assert.equal(relativeTime(NOW - 2 * 86400000, NOW), '2d ago');
  assert.notEqual(relativeTime(NOW - 9 * 86400000, NOW), 'Recently');
});

test('future or invalid timestamps do not show negative ages', () => {
  assert.equal(relativeTime(NOW + 60000, NOW), 'Just now');
  assert.equal(relativeTime('not-a-date', NOW), 'Recently');
});
