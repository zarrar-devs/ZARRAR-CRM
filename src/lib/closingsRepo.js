/**
 * Data access for paid closings. This is the ONLY module (besides api.js) that knows how closings are
 * stored in Appwrite. Pages call these functions and hand the plain objects to lib/closings.js for
 * all calculations, so moving to another database means rewriting this one file.
 *
 * Reads go straight to the database (permissions are enforced by Appwrite).
 * Writes go through the server function, which takes the employee identity from the session.
 */
import { callAdmin, listAll, Query, T } from './api';
import { ANNOUNCEMENT_DAYS, announcementCutoff, fromRow, monthBounds } from './closings';
import { cfg, tablesDB } from './appwrite';

const PAGE = 500;

/** Tell the rank badges that closings changed (no-op outside the browser). */
export const CLOSINGS_CHANGED = 'zarrar:closings-changed';
async function changed(promise) {
  const result = await promise;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CLOSINGS_CHANGED));
  return result;
}

export const closingsRepo = {
  /** Every closing, newest payment date first. One compact row each; calculations happen in the browser. */
  async all() {
    return (await listAll(T.closings, [Query.orderDesc('closedAt')], PAGE)).map(fromRow);
  },

  /** Closings whose payment date falls in one month ('YYYY-MM'): the small read behind the rank badges. */
  async month(monthKey) {
    const [from, to] = monthBounds(monthKey);
    return (await listAll(T.closings, [Query.greaterThanEqual('closedAt', from), Query.lessThan('closedAt', to)], PAGE)).map(fromRow);
  },

  /** Newest submissions inside the announcement window. Closings themselves are never deleted. */
  async recent({ now = new Date(), days = ANNOUNCEMENT_DAYS, limit = 30 } = {}) {
    const res = await tablesDB.listRows({
      databaseId: cfg.db,
      tableId: T.closings,
      queries: [Query.greaterThanEqual('$createdAt', announcementCutoff(now, days)), Query.orderDesc('$createdAt'), Query.limit(limit)],
    });
    return res.rows.map(fromRow);
  },

  /**
   * Private halves (total deal value + note) as { [closingId]: { dealValue, note } }.
   * Appwrite only returns the rows the signed-in user may read: all for owner/admin, own closings otherwise.
   */
  async privateMap() {
    try {
      const rows = await listAll(T.closingPrivate, [], PAGE);
      return Object.fromEntries(rows.map((r) => [r.$id, { dealValue: r.dealValue ?? null, note: r.note ?? null }]));
    } catch {
      return {};
    }
  },

  /** Correction history of one closing (owner/admin only), oldest first. */
  async audit(closingId) {
    return listAll(T.closingAudit, [Query.equal('closingId', closingId), Query.orderAsc('$createdAt')]);
  },

  submit: (payload) => changed(callAdmin('submitClosing', payload)),
  correct: (id, reason, changes) => changed(callAdmin('correctClosing', { id, reason, changes })),
  void: (id, reason) => changed(callAdmin('voidClosing', { id, reason })),
  restore: (id, reason) => changed(callAdmin('restoreClosing', { id, reason })),
};
