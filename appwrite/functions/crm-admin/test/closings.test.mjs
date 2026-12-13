/**
 * Behavioural tests for the crm-admin function using an in-memory fake of the Appwrite server SDK.
 * Run:  node --test appwrite/functions/crm-admin/test/
 * The real src/main.js is copied next to a stub `node-appwrite` package, so what runs here is the deployed code.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/* ---------- build sandbox with stub node-appwrite ---------- */
const sandbox = mkdtempSync(join(tmpdir(), 'crm-fn-'));
mkdirSync(join(sandbox, 'node_modules/node-appwrite'), { recursive: true });
writeFileSync(join(sandbox, 'package.json'), '{"type":"module"}');
writeFileSync(join(sandbox, 'node_modules/node-appwrite/package.json'), '{"name":"node-appwrite","type":"module","main":"index.js"}');
writeFileSync(join(sandbox, 'node_modules/node-appwrite/index.js'), `
export const state = { tables: {}, users: {}, seq: 0 };
globalThis.__fake = state;
const q = (method, attribute, values) => ({ method, attribute, values });
export const Query = {
  equal: (a, v) => q('equal', a, [v]), limit: (n) => q('limit', null, [n]),
  greaterThanEqual: (a, v) => q('gte', a, [v]), lessThan: (a, v) => q('lt', a, [v]), orderAsc: (a) => q('orderAsc', a, []),
};
export const Permission = { read: (r) => 'read(' + r + ')', update: (r) => 'update(' + r + ')' };
export const Role = { user: (id) => 'user:' + id };
export const ID = { unique: () => 'id' + (++state.seq).toString(36).padStart(10, '0') };
export class Client { setEndpoint() { return this; } setProject() { return this; } setKey() { return this; } }
const err = (code, type) => Object.assign(new Error(type), { code, type });
export class Users {
  async get({ userId }) { const u = state.users[userId]; if (!u) throw err(404, 'user_not_found'); return u; }
  async create({ userId, email, name }) { state.users[userId] = { $id: userId, email, name, status: true, labels: [] }; return state.users[userId]; }
  async updateLabels({ userId, labels }) { state.users[userId].labels = labels; }
  async updateName({ userId, name }) { state.users[userId].name = name; }
  async updateStatus({ userId, status }) { state.users[userId].status = status; }
  async updatePassword() {}
}
const table = (t) => (state.tables[t] ??= {});
export class TablesDB {
  async createRow({ tableId, rowId, data, permissions }) {
    const t = table(tableId); if (t[rowId]) throw err(409, 'row_already_exists');
    t[rowId] = { $id: rowId, $permissions: permissions || [], $createdAt: new Date().toISOString(), ...data }; return t[rowId];
  }
  // Like the real server, reads return COPIES: mutating a returned row never changes the stored one.
  async getRow({ tableId, rowId }) { const r = table(tableId)[rowId]; if (!r) throw err(404, 'row_not_found'); return structuredClone(r); }
  async updateRow({ tableId, rowId, data, permissions }) {
    const r = table(tableId)[rowId]; if (!r) throw err(404, 'row_not_found'); Object.assign(r, data); if (permissions) r.$permissions = permissions; return structuredClone(r);
  }
  async deleteRow({ tableId, rowId }) { await this.getRow({ tableId, rowId }); delete table(tableId)[rowId]; }
  async listRows({ tableId, queries = [] }) {
    let rows = Object.values(table(tableId)); let limit = 25;
    for (const f of queries) {
      if (f.method === 'equal') rows = rows.filter((r) => f.values.includes(r[f.attribute]));
      if (f.method === 'gte') rows = rows.filter((r) => r[f.attribute] >= f.values[0]);
      if (f.method === 'lt') rows = rows.filter((r) => r[f.attribute] < f.values[0]);
      if (f.method === 'limit') limit = f.values[0];
    }
    return { total: rows.length, rows: structuredClone(rows.slice(0, limit)) };
  }
}
`);
mkdirSync(join(sandbox, 'src'), { recursive: true });
copyFileSync(join(here, '../src/main.js'), join(sandbox, 'src/main.js'));
const fake = (await import(pathToFileURL(join(sandbox, 'node_modules/node-appwrite/index.js')).href)).state;
const handler = (await import(pathToFileURL(join(sandbox, 'src/main.js')).href)).default;

/* ---------- helpers ---------- */
process.env.APPWRITE_FUNCTION_API_ENDPOINT = 'http://x';
process.env.APPWRITE_FUNCTION_PROJECT_ID = 'p';

const addUser = (id, role, extra = {}) => {
  fake.users[id] = { $id: id, name: id, email: `${id}@x.com`, status: true, labels: role ? [role] : [], ...extra };
  if (role) fake.tables.employees ??= {};
  if (role) fake.tables.employees[`e_${id}`] = { $id: `e_${id}`, userId: id, name: id, role, status: 'active' };
};
const call = async (callerId, body) => {
  let out; const res = { json: (b, s = 200) => { out = { status: s, ...b }; return out; } };
  await handler({ req: { headers: { 'x-appwrite-user-id': callerId, 'x-appwrite-key': 'k' }, bodyJson: body }, res, error: () => {} });
  return out;
};
const today = new Date().toISOString().slice(0, 10);
const base = { action: 'submitClosing', key: 'key-aaaaaaaa-1', clientName: '  Acme   Ltd ', amountReceived: 500, currency: 'USD', closedAt: today };
const rows = (t) => Object.values(fake.tables[t] || {});

addUser('owner_zarrar', 'owner');
addUser('adm', 'admin');
addUser('ali', 'sales');
addUser('bob', 'outreach');
addUser('dev', 'developer');
addUser('norole', null);
fake.tables.services = { svc1: { $id: 'svc1', name: 'SEO' } };

/* ---------- tests ---------- */
test('employee submits: identity comes from the session, values are cleaned and stored', async () => {
  const r = await call('ali', { ...base, employeeId: 'bob' }); // trying to impersonate bob
  assert.equal(r.status, 403, 'a non-manager naming another employee is refused');
  const ok = await call('ali', base);
  assert.equal(ok.ok, true);
  const row = fake.tables.closings[ok.id];
  assert.equal(row.employeeId, 'ali');
  assert.equal(row.clientName, 'Acme Ltd');
  assert.equal(row.amountReceived, 500);
  assert.equal(row.closedAt, `${today}T12:00:00.000Z`);
  assert.equal(row.voidedAt, null);
  assert.equal(rows('closing_private').length, 0, 'no private row when there is no deal value or note');
});

test('retry / double click / refresh with the same key creates ONE closing', async () => {
  const before = rows('closings').length;
  const a = await call('bob', { ...base, key: 'key-retry-0001' });
  const b = await call('bob', { ...base, key: 'key-retry-0001' });
  const c = await call('bob', { ...base, key: 'key-retry-0001', clientName: 'Edited after retry' });
  assert.equal(a.id, b.id); assert.equal(b.id, c.id);
  assert.equal(b.duplicate, true);
  assert.equal(rows('closings').length, before + 1);
});

test('same key from a different user is a different submission', async () => {
  const a = await call('bob', { ...base, key: 'shared-key-0001', clientName: 'X1' });
  const b = await call('ali', { ...base, key: 'shared-key-0001', clientName: 'X2' });
  assert.notEqual(a.id, b.id);
});

test('accidental re-entry with a NEW key is blocked unless explicitly forced', async () => {
  const first = await call('bob', { ...base, key: 'dup-first-0001', clientName: 'Dup Client', amountReceived: 250 });
  assert.equal(first.ok, true);
  const again = await call('bob', { ...base, key: 'dup-second-001', clientName: 'dup   client', amountReceived: 250 });
  assert.equal(again.status, 409); assert.equal(again.code, 'possible_duplicate');
  const forced = await call('bob', { ...base, key: 'dup-third-0001', clientName: 'Dup Client', amountReceived: 250, force: true });
  assert.equal(forced.ok, true);
  const differentAmount = await call('bob', { ...base, key: 'dup-fourth-001', clientName: 'Dup Client', amountReceived: 251 });
  assert.equal(differentAmount.ok, true);
});

test('validation: amounts, dates, currency, deal value, service, role', async () => {
  const bad = async (patch, status = 400) => { const r = await call('ali', { ...base, key: `v-${Math.random().toString(36).slice(2)}-xx`, ...patch }); assert.equal(r.status, status, JSON.stringify(patch)); return r; };
  await bad({ amountReceived: 0 }); await bad({ amountReceived: -5 }); await bad({ amountReceived: 'abc' }); await bad({ amountReceived: 1e12 });
  await bad({ clientName: '   ' }); await bad({ currency: 'XXX' });
  await bad({ closedAt: '2999-01-01' }); await bad({ closedAt: '2026-02-31' }); await bad({ closedAt: 'yesterday' });
  await bad({ dealValue: 100, amountReceived: 500 }); await bad({ serviceId: 'missing' }); await bad({ key: 'short' });
  assert.equal((await call('dev', base)).status, 403, 'developers cannot record closings');
  assert.equal((await call('norole', base)).status, 403, 'users without a role cannot');
  assert.equal((await call('ghost', base)).status, 401, 'a caller id that is not a real user is treated as signed out');
});

test('partial payment: deal value + note are stored privately and readable only by the closer and managers', async () => {
  const r = await call('ali', { ...base, key: 'partial-0000001', clientName: 'Partial Co', amountReceived: 300, dealValue: 1000, note: ' half up front ', serviceId: 'svc1' });
  assert.equal(r.ok, true);
  assert.deepEqual([fake.tables.closings[r.id].amountReceived, fake.tables.closings[r.id].serviceId], [300, 'svc1']);
  const priv = fake.tables.closing_private[r.id];
  assert.deepEqual([priv.dealValue, priv.note], [1000, 'half up front']);
  assert.deepEqual(priv.$permissions, ['read(user:ali)']);
  assert.ok(!('dealValue' in fake.tables.closings[r.id]), 'deal value is not on the publicly readable row');
  const equal = await call('ali', { ...base, key: 'equal-dv-00001', clientName: 'Equal DV', dealValue: 500 });
  assert.equal(fake.tables.closing_private[equal.id], undefined, 'deal value equal to amount is not stored (derived)');
});

test('managers can record on behalf of an active employee (audited); inactive/unknown are refused', async () => {
  const r = await call('adm', { ...base, key: 'behalf-0000001', clientName: 'Behalf', employeeId: 'ali' });
  assert.equal(r.ok, true);
  assert.equal(fake.tables.closings[r.id].employeeId, 'ali');
  const a = rows('closing_audit').find((x) => x.closingId === r.id);
  assert.equal(a.action, 'create'); assert.equal(a.actorId, 'adm');
  assert.equal((await call('adm', { ...base, key: 'behalf-0000002', employeeId: 'nobody' })).status, 400);
});

test('only managers can correct / void / restore, a reason is mandatory, and every change is audited', async () => {
  const c = await call('ali', { ...base, key: 'corr-000000001', clientName: 'Fix Me', amountReceived: 100, note: 'first' });
  assert.equal((await call('ali', { action: 'correctClosing', id: c.id, reason: 'mine', changes: { amountReceived: 1 } })).status, 403);
  assert.equal((await call('ali', { action: 'voidClosing', id: c.id, reason: 'mine' })).status, 403);
  assert.equal((await call('adm', { action: 'correctClosing', id: c.id, changes: { amountReceived: 200 } })).status, 400, 'reason required');
  assert.equal((await call('adm', { action: 'correctClosing', id: c.id, reason: 'no change', changes: { amountReceived: 100 } })).status, 400, 'no-op rejected');

  const r = await call('adm', { action: 'correctClosing', id: c.id, reason: 'Customer paid 150, typo', changes: { amountReceived: 150, clientName: 'Fixed Co', closedAt: '2026-11-30', dealValue: 400, note: 'second' } });
  assert.equal(r.ok, true);
  const row = fake.tables.closings[c.id];
  assert.deepEqual([row.amountReceived, row.clientName, row.closedAt], [150, 'Fixed Co', '2026-11-30T12:00:00.000Z']);
  assert.deepEqual([fake.tables.closing_private[c.id].dealValue, fake.tables.closing_private[c.id].note], [400, 'second']);
  const audit = rows('closing_audit').filter((x) => x.closingId === c.id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actorId, 'adm'); assert.equal(audit[0].action, 'edit'); assert.equal(audit[0].reason, 'Customer paid 150, typo');
  const ch = JSON.parse(audit[0].changes);
  assert.deepEqual(ch.amountReceived, [100, 150]);
  assert.deepEqual(ch.clientName, ['Fix Me', 'Fixed Co']);
  assert.deepEqual(ch.note, ['first', 'second']);
  assert.equal(ch.dealValue[1], 400);
  assert.ok(audit[0].changes.length <= 1500);

  // void keeps the row + audit; restore brings it back
  assert.equal((await call('adm', { action: 'voidClosing', id: c.id, reason: 'refunded' })).ok, true);
  assert.ok(fake.tables.closings[c.id].voidedAt);
  assert.equal((await call('adm', { action: 'voidClosing', id: c.id, reason: 'again' })).status, 400);
  assert.equal((await call('adm', { action: 'correctClosing', id: c.id, reason: 'x y z', changes: { amountReceived: 5 } })).status, 400, 'voided closings cannot be edited');
  assert.equal((await call('owner_zarrar', { action: 'restoreClosing', id: c.id, reason: 'refund reversed' })).ok, true);
  assert.equal(fake.tables.closings[c.id].voidedAt, null);
  assert.deepEqual(rows('closing_audit').filter((x) => x.closingId === c.id).map((x) => x.action), ['edit', 'void', 'restore']);
  assert.ok(fake.tables.closings[c.id], 'the closing row itself is never deleted');
});

test('removing deal value and note deletes the private row (no empty leftovers)', async () => {
  const c = await call('ali', { ...base, key: 'clear-priv-0001', clientName: 'Clear', dealValue: 900, note: 'n' });
  assert.ok(fake.tables.closing_private[c.id]);
  await call('adm', { action: 'correctClosing', id: c.id, reason: 'clearing', changes: { dealValue: null, note: '' } });
  assert.equal(fake.tables.closing_private[c.id], undefined);
});

test('moving a closing to another employee moves who can read its private row', async () => {
  const c = await call('ali', { ...base, key: 'move-000000001', clientName: 'Move', note: 'private' });
  await call('adm', { action: 'correctClosing', id: c.id, reason: 'wrong closer', changes: { employeeId: 'bob' } });
  assert.equal(fake.tables.closings[c.id].employeeId, 'bob');
  assert.deepEqual(fake.tables.closing_private[c.id].$permissions, ['read(user:bob)']);
});

test('correcting a closing whose original closer is now inactive still works', async () => {
  const c = await call('bob', { ...base, key: 'inactive-00001', clientName: 'Inactive closer' });
  fake.tables.employees.e_bob.status = 'inactive';
  const r = await call('adm', { action: 'correctClosing', id: c.id, reason: 'fix amount', changes: { employeeId: 'bob', amountReceived: 777 } });
  assert.equal(r.ok, true);
  fake.tables.employees.e_bob.status = 'active';
});

test('role management: admins get full control but cannot touch owners; only owners grant owner', async () => {
  const mk = (caller, role) => call(caller, { action: 'createEmployee', name: 'New', email: `n${Math.random()}@x.com`, password: 'longenoughpass', role });
  assert.equal((await mk('ali', 'sales')).status, 403, 'employees cannot create employees');
  assert.equal((await mk('adm', 'sales')).ok, true);
  const newAdmin = await mk('adm', 'admin'); assert.equal(newAdmin.ok, true, 'admins can grant admin');
  assert.deepEqual(fake.users[newAdmin.userId].labels, ['admin']);
  assert.equal((await mk('adm', 'owner')).status, 400, 'admins cannot create owners');
  assert.equal((await mk('owner_zarrar', 'owner')).ok, true, 'an owner can grant owner');

  assert.equal((await call('adm', { action: 'updateEmployee', userId: 'owner_zarrar', role: 'sales' })).status, 403, 'admin cannot demote an owner');
  assert.equal((await call('adm', { action: 'resetPassword', userId: 'owner_zarrar', password: 'abcdefghijkl' })).status, 403);
  assert.equal((await call('adm', { action: 'updateEmployee', userId: 'adm', role: 'sales' })).status, 400, 'cannot change own role');
  const secondOwner = rows('employees').find((e) => e.role === 'owner' && e.userId !== 'owner_zarrar');
  assert.equal((await call(secondOwner.userId, { action: 'updateEmployee', userId: 'owner_zarrar', status: 'inactive' })).status, 403, 'the primary owner is untouchable by others');
  assert.equal((await call('adm', { action: 'updateEmployee', userId: 'ali', role: 'admin' })).ok, true, 'admin can promote an employee to admin');
  assert.deepEqual(fake.users.ali.labels, ['admin']);
  assert.equal((await call('adm', { action: 'updateEmployee', userId: 'ali', role: 'sales' })).ok, true);
  assert.equal((await call('adm', { action: 'assign', type: 'project', rowId: 'x' })).status, 400, 'project assignment no longer exists');
});

test('unauthenticated and disabled callers are refused', async () => {
  let out; await handler({ req: { headers: {}, bodyJson: base }, res: { json: (b, s) => { out = { status: s, ...b }; } }, error() {} });
  assert.equal(out.status, 401);
  fake.users.ali.status = false;
  assert.equal((await call('ali', base)).status, 403);
  fake.users.ali.status = true;
});
