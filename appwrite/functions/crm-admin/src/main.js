import { createHash } from 'node:crypto';
import { Client, Users, TablesDB, ID, Query, Permission, Role } from 'node-appwrite';

/**
 * crm-admin: the ONLY place privileged writes happen (the API key never reaches the browser).
 * The caller's identity comes from Appwrite itself (x-appwrite-user-id), never from the request body.
 *
 * Roles are Appwrite user labels: owner | admin | sales | outreach | developer.
 *   owner / admin  = "managers": full control (employees, clients, money, closings, corrections, settings).
 *   sales / outreach / owner / admin may record paid closings.
 *
 * Employee actions (managers only)
 *   createEmployee   { name, email, password, role, phone? }
 *   updateEmployee   { userId, name?, role?, status?, phone? }
 *   resetPassword    { userId, password }
 *
 * Paid-closing actions
 *   submitClosing    { key, clientName, company?, serviceId?, amountReceived, currency, closedAt:'YYYY-MM-DD',
 *                      dealValue?, note?, employeeId? (managers only), force? }       any closer
 *   correctClosing   { id, reason, changes:{ ...same fields } }                       managers only, audited
 *   voidClosing      { id, reason }                                                   managers only, audited
 *   restoreClosing   { id, reason }                                                   managers only, audited
 */

const DB = process.env.CRM_DATABASE_ID || 'zarrar_crm';
const PRIMARY_OWNER = process.env.CRM_PRIMARY_OWNER_ID || 'owner_zarrar';

const ALL_ROLES = ['owner', 'admin', 'sales', 'outreach', 'developer'];
const MANAGERS = ['owner', 'admin'];
const CLOSERS = ['owner', 'admin', 'sales', 'outreach'];
const ASSIGNABLE = ['admin', 'sales', 'outreach', 'developer']; // 'owner' may additionally be granted, by an owner only
const CURRENCIES = ['USD', 'GBP', 'EUR', 'PKR', 'AED', 'CAD', 'AUD'];

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const bad = (message, code) => new HttpError(400, message, code);

const round2 = (n) => Math.round(n * 100) / 100;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const trunc = (v) => (typeof v === 'string' && v.length > 90 ? `${v.slice(0, 87)}...` : v);
const roleOf = (labels = []) => ALL_ROLES.find((r) => labels.includes(r)) || null;
const isNotFound = (e) => e && (e.code === 404 || e.type === 'document_not_found' || e.type === 'row_not_found');
const isConflict = (e) => e && (e.code === 409 || String(e.type || '').includes('already_exists'));

/* ---------------- closing field validation ---------------- */

const ymdToClosedAt = (ymd) => `${ymd}T12:00:00.000Z`;

function parseYmd(v) {
  const s = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad('Choose a valid payment date.');
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 2000) throw bad('Choose a valid payment date.');
  // allow up to 36h ahead of UTC so a user in UTC+14 can enter their own "today"
  if (t.getTime() > Date.now() + 36 * 3600 * 1000) throw bad('The payment date cannot be in the future. Only record a closing after payment was received.');
  return s;
}

function parseMoney(v, label) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw bad(`${label} must be a number greater than zero.`);
  if (n > 1e9) throw bad(`${label} is too large.`);
  return round2(n);
}

/** Validates only the fields that are present (or all required ones when `full`). */
function parseClosingFields(src, full) {
  const out = {};
  const has = (k) => src[k] !== undefined;
  if (full || has('clientName')) {
    const v = clean(src.clientName, 120);
    if (!v) throw bad('Client name is required.');
    out.clientName = v;
  }
  if (has('company')) out.company = clean(src.company, 120) || null;
  if (has('serviceId')) out.serviceId = clean(src.serviceId, 36) || null;
  if (full || has('amountReceived')) out.amountReceived = parseMoney(src.amountReceived, 'Amount received');
  if (full || has('currency')) {
    const c = clean(src.currency, 3).toUpperCase();
    if (!CURRENCIES.includes(c)) throw bad('Choose a supported currency.');
    out.currency = c;
  }
  if (full || has('closedAt')) out.closedAt = ymdToClosedAt(parseYmd(src.closedAt));
  if (has('dealValue')) out.dealValue = src.dealValue === null || src.dealValue === '' ? null : parseMoney(src.dealValue, 'Total deal value');
  if (has('note')) out.note = clean(src.note, 300) || null;
  return out;
}

/* ---------------- handler ---------------- */

export default async ({ req, res, error }) => {
  const callerId = req.headers['x-appwrite-user-id'];
  const key = req.headers['x-appwrite-key'];
  if (!callerId || !key) return res.json({ ok: false, error: 'You must be signed in.' }, 401);

  const client = new Client()
    .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT)
    .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
    .setKey(key);
  const users = new Users(client);
  const db = new TablesDB(client);

  const getRow = (tableId, rowId) => db.getRow({ databaseId: DB, tableId, rowId });
  const getRowOrNull = async (tableId, rowId) => { try { return await getRow(tableId, rowId); } catch (e) { if (isNotFound(e)) return null; throw e; } };
  const findEmployee = async (userId) => (await db.listRows({ databaseId: DB, tableId: 'employees', queries: [Query.equal('userId', userId), Query.limit(1)] })).rows[0] || null;

  try {
    const caller = await users.get({ userId: callerId }).catch((e) => { throw isNotFound(e) ? new HttpError(401, 'You must be signed in.') : e; });
    if (!caller.status) throw new HttpError(403, 'This account is disabled.');
    const callerRole = roleOf(caller.labels || []);
    if (!callerRole) throw new HttpError(403, 'Your account has no role yet.');
    const isManager = MANAGERS.includes(callerRole);

    const body = req.bodyJson && typeof req.bodyJson === 'object' ? req.bodyJson : {};
    const { action } = body;

    const needManager = () => { if (!isManager) throw new HttpError(403, 'Only an owner or admin can do this.'); };

    /** Employee-management safety rules shared by update / reset. */
    const guardTarget = (targetUserId, targetRole) => {
      if (targetUserId === PRIMARY_OWNER && callerId !== PRIMARY_OWNER) throw new HttpError(403, 'The primary owner account cannot be changed by anyone else.');
      if (targetRole === 'owner' && callerRole !== 'owner') throw new HttpError(403, 'Only an owner can change an owner account.');
    };

    /* ===================== employees ===================== */

    if (action === 'createEmployee') {
      needManager();
      const { name, email, password, role, phone } = body;
      if (!name || !email || !password) throw bad('Name, email and password are required.');
      const allowed = callerRole === 'owner' ? [...ASSIGNABLE, 'owner'] : ASSIGNABLE;
      if (!allowed.includes(role)) throw bad(role === 'owner' ? 'Only an owner can create another owner.' : 'Role must be admin, sales, outreach or developer.');
      if (String(password).length < 10) throw bad('Password must be at least 10 characters.');
      const userId = ID.unique();
      await users.create({ userId, email, password, name });
      await users.updateLabels({ userId, labels: [role] });
      await db.createRow({
        databaseId: DB,
        tableId: 'employees',
        rowId: ID.unique(),
        data: { userId, name, email, role, status: 'active', phone: phone || null, joinedAt: new Date().toISOString(), createdBy: callerId },
        permissions: [Permission.read(Role.user(userId))],
      });
      return res.json({ ok: true, userId });
    }

    if (action === 'updateEmployee') {
      needManager();
      const { userId, name, role, status, phone } = body;
      if (!userId) throw bad('userId is required.');
      if (userId === callerId && (role || status)) throw bad('You cannot change your own role or status.');
      const row = await findEmployee(userId);
      if (!row) throw new HttpError(404, 'Employee not found.');
      guardTarget(userId, row.role);
      if (role) {
        const allowed = callerRole === 'owner' ? [...ASSIGNABLE, 'owner'] : ASSIGNABLE;
        if (!allowed.includes(role)) throw bad(role === 'owner' ? 'Only an owner can grant the owner role.' : 'Invalid role.');
      }
      const data = {};
      if (name) { await users.updateName({ userId, name }); data.name = name; }
      if (role) { await users.updateLabels({ userId, labels: [role] }); data.role = role; }
      if (status) { await users.updateStatus({ userId, status: status === 'active' }); data.status = status; }
      if (phone !== undefined) data.phone = phone || null;
      await db.updateRow({ databaseId: DB, tableId: 'employees', rowId: row.$id, data });
      return res.json({ ok: true });
    }

    if (action === 'resetPassword') {
      needManager();
      const { userId, password } = body;
      if (!userId || String(password || '').length < 10) throw bad('userId and a password of 10+ characters are required.');
      const row = await findEmployee(userId);
      if (!row) throw new HttpError(404, 'Employee not found.');
      if (userId !== callerId) guardTarget(userId, row.role);
      await users.updatePassword({ userId, password });
      return res.json({ ok: true });
    }

    /* ===================== paid closings ===================== */

    /** Optional private half of a closing: total deal value (partial payments) and a short note. */
    const readPrivate = (id) => getRowOrNull('closing_private', id);
    const privPerms = (employeeId) => [Permission.read(Role.user(employeeId))];

    const requireEmployee = async (userId) => {
      const e = await findEmployee(userId);
      if (!e || e.status !== 'active') throw bad('That employee does not exist or is not active.');
      return e;
    };
    const requireService = async (serviceId) => {
      if (!serviceId) return;
      if (!(await getRowOrNull('services', serviceId))) throw bad('That service does not exist.');
    };
    const writeAudit = (closingId, auditAction, changes, reason) => db.createRow({
      databaseId: DB,
      tableId: 'closing_audit',
      rowId: ID.unique(),
      data: { closingId, actorId: callerId, action: auditAction, changes: changes ? JSON.stringify(changes).slice(0, 1500) : null, reason: reason || null },
    });
    const needReason = () => {
      const reason = clean(body.reason, 200);
      if (reason.length < 3) throw bad('Please give a short reason (at least 3 characters). It is saved in the audit trail.');
      return reason;
    };
    const loadClosing = async () => {
      const id = clean(body.id, 36);
      if (!id) throw bad('Closing id is required.');
      const row = await getRowOrNull('closings', id);
      if (!row) throw new HttpError(404, 'Closing not found.');
      return row;
    };

    if (action === 'submitClosing') {
      if (!CLOSERS.includes(callerRole)) throw new HttpError(403, 'Your role cannot record paid closings.');

      // The closer is ALWAYS the signed-in user. Only managers may record on behalf of someone else.
      let employeeId = callerId;
      if (body.employeeId && body.employeeId !== callerId) {
        needManager();
        employeeId = (await requireEmployee(body.employeeId)).userId;
      }

      const submissionKey = String(body.key ?? '');
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(submissionKey)) throw bad('Missing submission key. Reload the page and try again.');

      const f = parseClosingFields(body, true);
      const dealValue = parseClosingFields({ dealValue: body.dealValue }, false).dealValue ?? null;
      const note = clean(body.note, 300) || null;
      if (dealValue !== null && dealValue < f.amountReceived) throw bad('Total deal value cannot be less than the amount received.');
      const privateData = { dealValue: dealValue !== null && dealValue > f.amountReceived ? dealValue : null, note };
      await requireService(clean(body.serviceId, 36) || null);

      // Deterministic id: a retry, double click or refresh of the same submission can only ever create ONE row.
      const rowId = `c${createHash('sha256').update(`${callerId}:${submissionKey}`).digest('hex').slice(0, 35)}`;
      const existing = await getRowOrNull('closings', rowId);
      if (existing) return res.json({ ok: true, id: rowId, duplicate: true });

      // Same closer + same day + same client + same amount is almost certainly an accidental double entry.
      if (!body.force) {
        // A day range (not an exact timestamp match) so it does not depend on how Appwrite normalises datetimes.
        const dayStart = `${f.closedAt.slice(0, 10)}T00:00:00.000Z`;
        const nextDay = new Date(Date.parse(dayStart) + 86400000).toISOString();
        const sameDay = await db.listRows({
          databaseId: DB, tableId: 'closings',
          queries: [Query.equal('employeeId', employeeId), Query.greaterThanEqual('closedAt', dayStart), Query.lessThan('closedAt', nextDay), Query.limit(50)],
        });
        const norm = (s) => String(s || '').toLowerCase();
        const dup = sameDay.rows.find((r) => !r.voidedAt && norm(r.clientName) === norm(f.clientName) && r.currency === f.currency && Number(r.amountReceived) === f.amountReceived);
        if (dup) throw new HttpError(409, 'A closing with the same client, amount and date already exists for this employee.', 'possible_duplicate');
      }

      const hasPrivate = privateData.dealValue !== null || privateData.note !== null;
      if (hasPrivate) {
        await db.createRow({ databaseId: DB, tableId: 'closing_private', rowId, data: privateData, permissions: privPerms(employeeId) });
      }
      try {
        await db.createRow({
          databaseId: DB, tableId: 'closings', rowId,
          data: { employeeId, clientName: f.clientName, company: f.company ?? null, serviceId: f.serviceId ?? null, amountReceived: f.amountReceived, currency: f.currency, closedAt: f.closedAt, voidedAt: null },
        });
      } catch (e) {
        if (hasPrivate) await db.deleteRow({ databaseId: DB, tableId: 'closing_private', rowId }).catch(() => {});
        if (isConflict(e)) return res.json({ ok: true, id: rowId, duplicate: true });
        throw e;
      }
      if (employeeId !== callerId) await writeAudit(rowId, 'create', { onBehalfOf: [callerId, employeeId] }, 'Recorded by a manager on behalf of the employee');
      return res.json({ ok: true, id: rowId });
    }

    if (action === 'correctClosing') {
      needManager();
      const reason = needReason();
      const row = await loadClosing();
      if (row.voidedAt) throw bad('This closing is voided. Restore it before correcting it.');
      const priv = await readPrivate(row.$id);

      const incoming = body.changes && typeof body.changes === 'object' ? body.changes : {};
      const parsed = parseClosingFields(incoming, false);
      // Only validate the employee when the closing is being MOVED to someone else (the original closer may since be inactive).
      const nextEmployeeId = incoming.employeeId && incoming.employeeId !== row.employeeId ? (await requireEmployee(incoming.employeeId)).userId : row.employeeId;
      if (incoming.serviceId) await requireService(parsed.serviceId);

      const oldPublic = { employeeId: row.employeeId, clientName: row.clientName, company: row.company ?? null, serviceId: row.serviceId ?? null, amountReceived: Number(row.amountReceived), currency: row.currency, closedAt: row.closedAt };
      const newPublic = { ...oldPublic, ...Object.fromEntries(Object.entries(parsed).filter(([k]) => !['dealValue', 'note'].includes(k))), employeeId: nextEmployeeId };
      const oldPriv = { dealValue: priv?.dealValue ?? null, note: priv?.note ?? null };
      const newPriv = { dealValue: 'dealValue' in parsed ? parsed.dealValue : oldPriv.dealValue, note: 'note' in parsed ? parsed.note : oldPriv.note };
      if (newPriv.dealValue !== null && newPriv.dealValue <= newPublic.amountReceived) newPriv.dealValue = null; // deal value only stored for partial payments

      const sameDate = (a, b) => String(a).slice(0, 10) === String(b).slice(0, 10);
      const changes = {};
      Object.keys(newPublic).forEach((k) => {
        const same = k === 'closedAt' ? sameDate(oldPublic[k], newPublic[k]) : oldPublic[k] === newPublic[k];
        if (!same) changes[k] = [trunc(oldPublic[k]), trunc(newPublic[k])];
      });
      Object.keys(newPriv).forEach((k) => { if (oldPriv[k] !== newPriv[k]) changes[k] = [trunc(oldPriv[k]), trunc(newPriv[k])]; });
      if (!Object.keys(changes).length) throw bad('Nothing was changed.');

      // Audit first (so a correction can never exist without its trail); roll the audit back if the update fails.
      const audit = await writeAudit(row.$id, 'edit', changes, reason);
      const publicDelta = Object.fromEntries(Object.keys(newPublic).filter((k) => k in changes).map((k) => [k, newPublic[k]]));
      try {
        if (Object.keys(publicDelta).length) await db.updateRow({ databaseId: DB, tableId: 'closings', rowId: row.$id, data: publicDelta });
        const privChanged = ['dealValue', 'note'].some((k) => k in changes) || nextEmployeeId !== oldPublic.employeeId;
        if (privChanged) {
          const empty = newPriv.dealValue === null && newPriv.note === null;
          if (empty && priv) await db.deleteRow({ databaseId: DB, tableId: 'closing_private', rowId: row.$id });
          else if (!empty && priv) await db.updateRow({ databaseId: DB, tableId: 'closing_private', rowId: row.$id, data: newPriv, permissions: privPerms(nextEmployeeId) });
          else if (!empty) await db.createRow({ databaseId: DB, tableId: 'closing_private', rowId: row.$id, data: newPriv, permissions: privPerms(nextEmployeeId) });
        }
      } catch (e) {
        if (Object.keys(publicDelta).length) {
          await db.updateRow({ databaseId: DB, tableId: 'closings', rowId: row.$id, data: Object.fromEntries(Object.keys(publicDelta).map((k) => [k, oldPublic[k]])) }).catch(() => {});
        }
        await db.deleteRow({ databaseId: DB, tableId: 'closing_audit', rowId: audit.$id }).catch(() => {});
        throw e;
      }
      return res.json({ ok: true, changed: Object.keys(changes) });
    }

    if (action === 'voidClosing' || action === 'restoreClosing') {
      needManager();
      const reason = needReason();
      const row = await loadClosing();
      const voiding = action === 'voidClosing';
      if (voiding && row.voidedAt) throw bad('This closing is already voided.');
      if (!voiding && !row.voidedAt) throw bad('This closing is not voided.');
      const audit = await writeAudit(row.$id, voiding ? 'void' : 'restore', null, reason);
      try {
        await db.updateRow({ databaseId: DB, tableId: 'closings', rowId: row.$id, data: { voidedAt: voiding ? new Date().toISOString() : null } });
      } catch (e) {
        await db.deleteRow({ databaseId: DB, tableId: 'closing_audit', rowId: audit.$id }).catch(() => {});
        throw e;
      }
      return res.json({ ok: true });
    }

    throw bad('Unknown action.');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status >= 500) error(`${e.message}`);
    return res.json({ ok: false, error: e.message || 'Server error', code: e.code && typeof e.code === 'string' ? e.code : undefined }, status);
  }
};
