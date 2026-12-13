import { cfg, functions, ID, Query, tablesDB } from './appwrite';

export const FINANCIAL_DATA_CHANGED_EVENT = 'zarrar:financial-data-changed';

export const T = {
  employees: 'employees',
  clients: 'clients',
  services: 'services',
  clientServices: 'client_services',
  payments: 'payments',
  expenses: 'expenses',
  closings: 'closings',
  closingPrivate: 'closing_private',
  closingAudit: 'closing_audit',
};

const notifyFinancialDataChanged = (tableId) => {
  if ([T.clients, T.clientServices, T.payments, T.expenses].includes(tableId) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(FINANCIAL_DATA_CHANGED_EVENT));
  }
};

const flat = (r) => ({ ...r, id: r.$id });

/** Fetch every row of a table (paginated, `pageSize` per request; Appwrite allows up to 5000). */
export async function listAll(tableId, queries = [], pageSize = 100) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 400; i++) {
    const q = [...queries, Query.limit(pageSize)];
    if (cursor) q.push(Query.cursorAfter(cursor));
    const res = await tablesDB.listRows({ databaseId: cfg.db, tableId, queries: q });
    out.push(...res.rows.map(flat));
    if (res.rows.length < pageSize) break;
    cursor = res.rows[res.rows.length - 1].$id;
  }
  return out;
}

/** Partial-match client search by name, company, email or client ID (max 8 results). */
export async function searchClients(term) {
  const res = await tablesDB.listRows({
    databaseId: cfg.db,
    tableId: T.clients,
    queries: [
      Query.or([Query.contains('name', term), Query.contains('company', term), Query.contains('email', term), Query.contains('clientCode', term)]),
      Query.limit(8),
    ],
  });
  return res.rows.map(flat);
}

export async function getRow(tableId, rowId) {
  return flat(await tablesDB.getRow({ databaseId: cfg.db, tableId, rowId }));
}

export async function createRow(tableId, data, permissions, rowId = ID.unique()) {
  const args = { databaseId: cfg.db, tableId, rowId, data };
  if (permissions) args.permissions = permissions;
  const row = flat(await tablesDB.createRow(args));
  notifyFinancialDataChanged(tableId);
  return row;
}

export async function updateRow(tableId, rowId, data, permissions) {
  const args = { databaseId: cfg.db, tableId, rowId, data };
  if (permissions) args.permissions = permissions;
  const row = flat(await tablesDB.updateRow(args));
  notifyFinancialDataChanged(tableId);
  return row;
}

export async function deleteRow(tableId, rowId) {
  await tablesDB.deleteRow({ databaseId: cfg.db, tableId, rowId });
  notifyFinancialDataChanged(tableId);
}

/** Create a row with an auto-generated code like CL-0001 (retries if two people collide). */
export async function createWithCode(tableId, field, prefix, data, permissions) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await listAll(tableId, [Query.select([field])]);
    const max = existing.reduce((m, r) => Math.max(m, parseInt(String(r[field]).split('-')[1], 10) || 0), 0);
    const code = `${prefix}-${String(max + 1 + attempt).padStart(4, '0')}`;
    try {
      return await createRow(tableId, { ...data, [field]: code }, permissions);
    } catch (e) {
      if (e.code !== 409) throw e;
    }
  }
  throw new Error('Could not generate a unique ID. Please try again.');
}

/** Call the server-side function. Who may do what is decided on the server from the caller's own session, never from this payload. */
export async function callAdmin(action, payload = {}) {
  const exec = await functions.createExecution({
    functionId: cfg.adminFn,
    body: JSON.stringify({ action, ...payload }),
    async: false,
    method: 'POST',
  });
  let body = {};
  try { body = JSON.parse(exec.responseBody || '{}'); } catch { /* ignore */ }
  if (exec.responseStatusCode >= 400 || body.ok === false) {
    throw Object.assign(new Error(body.error || `Server function failed (${exec.responseStatusCode}). Is it deployed?`), { code: body.code });
  }
  return body;
}

export { ID, Query };
