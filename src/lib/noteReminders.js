export const NOTE_REMINDER_REPEAT_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Return notes whose exact reminder timestamp has arrived (or passed).
 * Date.parse compares the full date and time, not just the clock portion.
 */
export function getDueNoteReminders(notes, now = Date.now()) {
  const current = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(current)) return [];

  return (Array.isArray(notes) ? notes : [])
    .map((note) => {
      if (!note || typeof note.id !== 'string' || !note.reminderAt) return null;
      const dueAt = Date.parse(note.reminderAt);
      if (!Number.isFinite(dueAt) || current < dueAt) return null;
      const reminderSetAt = typeof note.reminderSetAt === 'string' ? note.reminderSetAt : '';
      return {
        ...note,
        dueAt,
        reminderKey: `${note.id}:${new Date(dueAt).toISOString()}:${reminderSetAt}`,
        reminderState: 'due',
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.dueAt - b.dueAt);
}

/**
 * Slot 0 is the initial popup at the reminder's scheduled time.
 * Slot 1 is 15 minutes later, slot 2 is 30 minutes later, and so on.
 * A caller persists the last displayed slot to prevent reload/interval spam.
 */
export function getReminderPopupSlot(reminderAt, now = Date.now(), intervalMs = NOTE_REMINDER_REPEAT_INTERVAL_MS) {
  const dueAt = Date.parse(reminderAt);
  const current = now instanceof Date ? now.getTime() : Number(now);
  const interval = Number(intervalMs);
  if (!Number.isFinite(dueAt) || !Number.isFinite(current) || !Number.isFinite(interval) || interval <= 0 || current < dueAt) return -1;
  return Math.floor((current - dueAt) / interval);
}

export function reminderStatusLabel(reminder) {
  return reminder?.reminderState === 'due' ? 'Due now' : 'Not due yet';
}
