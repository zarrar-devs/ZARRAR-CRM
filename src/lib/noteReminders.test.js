import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDueNoteReminders,
  getReminderPopupSlot,
  NOTE_REMINDER_REPEAT_INTERVAL_MS,
  reminderStatusLabel,
} from './noteReminders.js';

const DUE = Date.parse('2026-12-11T07:34:00.000Z');
const note = (id, reminderAt, extra = {}) => ({ id, title: id, reminderAt, ...extra });
const minutesAfterDue = (minutes) => DUE + minutes * 60 * 1000;

test('does not alert before the exact date and reminder time', () => {
  assert.deepEqual(getDueNoteReminders([note('before', new Date(DUE + 1).toISOString())], DUE), []);
  assert.deepEqual(getDueNoteReminders([note('tomorrow', '2026-12-12T07:34:00.000Z')], DUE), []);
});

test('alerts at the exact scheduled date and time, including after it', () => {
  assert.equal(getDueNoteReminders([note('exact', new Date(DUE).toISOString())], DUE).length, 1);
  assert.equal(getDueNoteReminders([note('late', new Date(DUE).toISOString())], DUE + 1000).length, 1);
});

test('ignores cleared and invalid reminders', () => {
  assert.deepEqual(getDueNoteReminders([
    note('cleared', null),
    note('invalid', 'not-a-date'),
    note('no-id', new Date(DUE).toISOString(), { id: 10 }),
  ], DUE), []);
});

test('popup slots are initial, then every fifteen minutes', () => {
  const at = new Date(DUE).toISOString();
  assert.equal(getReminderPopupSlot(at, DUE - 1), -1);
  assert.equal(getReminderPopupSlot(at, DUE), 0);
  assert.equal(getReminderPopupSlot(at, minutesAfterDue(14)), 0);
  assert.equal(getReminderPopupSlot(at, minutesAfterDue(15)), 1);
  assert.equal(getReminderPopupSlot(at, minutesAfterDue(30)), 2);
  assert.equal(NOTE_REMINDER_REPEAT_INTERVAL_MS, 15 * 60 * 1000);
});

test('reminder key changes when a reminder is re-created for the same timestamp', () => {
  const reminderAt = new Date(DUE).toISOString();
  const first = getDueNoteReminders([note('same-note', reminderAt, { reminderSetAt: '2026-12-11T07:00:00.000Z' })], DUE)[0];
  const second = getDueNoteReminders([note('same-note', reminderAt, { reminderSetAt: '2026-12-11T07:10:00.000Z' })], DUE)[0];
  assert.notEqual(first.reminderKey, second.reminderKey);
});

test('due reminder status is human-readable', () => {
  const [result] = getDueNoteReminders([note('due', new Date(DUE).toISOString())], DUE);
  assert.equal(reminderStatusLabel(result), 'Due now');
});
