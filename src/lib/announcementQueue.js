/**
 * Build in-memory toast candidates without persisting notification records.
 * On the first fetch, only announcements newer than the existing read marker
 * are considered; without a marker, historical rows are treated as baseline.
 */
export function findNewClosingAnnouncements({ items, knownIds, seenAt, userId, initialLoad = false }) {
  const known = knownIds instanceof Set ? knownIds : new Set(knownIds || []);
  return (items || []).filter((item) => {
    if (!item?.id || item.employeeId === userId || !item.createdAt) return false;
    if (initialLoad) return Boolean(seenAt) && item.createdAt > seenAt;
    return !known.has(item.id);
  });
}

/** Merge and de-duplicate queued notifications; oldest items are shown first. */
export function mergeClosingAnnouncementQueue(current, incoming, limit = 8) {
  const byId = new Map();
  for (const item of [...(current || []), ...(incoming || [])]) {
    if (item?.id) byId.set(item.id, item);
  }
  return [...byId.values()]
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .slice(-Math.max(1, limit));
}

export function removeSeenClosingAnnouncements(queue, seenAt) {
  if (!seenAt) return queue || [];
  return (queue || []).filter((item) => item.createdAt > seenAt);
}
