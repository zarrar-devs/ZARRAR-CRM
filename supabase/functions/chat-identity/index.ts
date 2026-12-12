// Appwrite -> Supabase Auth bridge for ZARRAR CRM Team Chat.
// This function verifies Appwrite JWTs itself before using server-only Supabase keys.

declare const Deno: { env: { get(name: string): string | undefined }, serve(handler: (req: Request) => Promise<Response>): void };

const APPWRITE = 'https://sgp.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = '6b13be00001c5b1d1524';
const APPWRITE_DATABASE = 'zarrar_crm';
const SUPABASE_FALLBACK = 'https://nvkhqdixakzwwvuefrjy.supabase.co';
const PUBLIC_KEY_FALLBACK = 'sb_publishable_XVkwd-CBBBOoABm1E4EnFg_NNS_F5l5';
const ROLES = new Set(['owner', 'admin', 'sales', 'outreach', 'developer']);
const encoder = new TextEncoder();
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-appwrite-jwt',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
function objectEnv(name: string): Record<string, string> {
  try { const parsed = JSON.parse(Deno.env.get(name) || '{}'); return parsed && typeof parsed === 'object' ? parsed : {}; }
  catch { return {}; }
}
function runtime() {
  const url = (Deno.env.get('SUPABASE_URL') || SUPABASE_FALLBACK).replace(/\/$/, '');
  const secret = objectEnv('SUPABASE_SECRET_KEYS').default || Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const publishable = objectEnv('SUPABASE_PUBLISHABLE_KEYS').default || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || PUBLIC_KEY_FALLBACK;
  if (!url || !secret || !publishable) throw new Error('Supabase Edge Function runtime keys are unavailable.');
  return { url, secret, publishable };
}
function adminHeaders(secret: string, extra: Record<string, string> = {}) {
  // New sb_secret_* keys are opaque API keys, not JWTs: send only as apikey.
  // A legacy service_role value is a JWT and also needs Authorization: Bearer.
  return {
    apikey: secret,
    ...(secret.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${secret}` }),
    'Content-Type': 'application/json',
    ...extra,
  };
}
async function readJson(response: Response, description: string): Promise<any> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = String(data?.msg || data?.message || data?.error_description || data?.error || response.status);
    throw new Error(`${description}: ${detail.slice(0, 220)}`);
  }
  return data;
}
async function sha256(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function internalCredentials(appwriteId: string, secret: string) {
  // Passwords are derived from the Supabase server secret, not source constants.
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(`zarrar-chat:${appwriteId}`)));
  return {
    email: `crm-${(await sha256(appwriteId)).slice(0, 40)}@example.com`,
    password: [...signed].map((b) => b.toString(16).padStart(2, '0')).join('') + 'Z9!',
  };
}
async function verifyAppwrite(jwt: string) {
  const headers = { 'X-Appwrite-Project': APPWRITE_PROJECT, 'X-Appwrite-JWT': jwt };
  const accountResponse = await fetch(`${APPWRITE}/account`, { headers, signal: AbortSignal.timeout(10000) });
  if (accountResponse.status === 401 || accountResponse.status === 403) {
    throw Object.assign(new Error('Your CRM session is invalid or expired. Please sign in again.'), { status: 401 });
  }
  const account = await readJson(accountResponse, 'Appwrite could not verify your CRM session');
  if (!account?.$id || account.status === false) throw Object.assign(new Error('This CRM account is disabled.'), { status: 403 });
  const assignedRoles = [...ROLES].filter((role) => Array.isArray(account.labels) && account.labels.includes(role));
  if (assignedRoles.length !== 1) throw Object.assign(new Error('Your CRM account does not have one valid staff role.'), { status: 403 });

  const query = new URLSearchParams();
  query.append('queries[]', JSON.stringify({ method: 'limit', values: [5000] }));
  const listResponse = await fetch(`${APPWRITE}/tablesdb/${APPWRITE_DATABASE}/tables/employees/rows?${query}`, {
    headers, signal: AbortSignal.timeout(15000),
  });
  if (!listResponse.ok) {
    const error = await listResponse.json().catch(() => ({}));
    console.error('Appwrite chat employee list failed', { status: listResponse.status, code: error?.code || listResponse.status, type: error?.type || '' });
    throw Object.assign(new Error('The CRM employee directory could not be checked. Check employee-table read permissions.'), { status: 503 });
  }
  const directory = await listResponse.json().catch(() => ({}));
  if (!Array.isArray(directory?.rows)) throw Object.assign(new Error('Appwrite returned an invalid employee directory.'), { status: 503 });
  const matches = directory.rows.filter((row: any) => row?.userId === account.$id);
  const role = assignedRoles[0];
  if (matches.length !== 1 || matches[0]?.status !== 'active' || matches[0]?.role !== role) {
    throw Object.assign(new Error('No unique active employee record matching your CRM role was found.'), { status: 403 });
  }

  const employees = new Map<string, any>();
  for (const row of directory.rows) {
    if (!row?.userId || !ROLES.has(row.role)) continue;
    const appwrite_user_id = String(row.userId);
    employees.set(appwrite_user_id, {
      appwrite_user_id,
      display_name: String(row.name || row.email || 'Employee').trim().slice(0, 120) || 'Employee',
      email: String(row.email || '').trim().slice(0, 254),
      role: row.role,
      is_active: row.status === 'active',
    });
  }
  return { currentId: account.$id, employees: [...employees.values()] };
}
async function listAuthUsers(url: string, secret: string) {
  const users: any[] = [];
  for (let page = 1; page <= 100; page++) {
    const data = await readJson(await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, {
      headers: adminHeaders(secret), signal: AbortSignal.timeout(15000),
    }), 'Could not load internal chat identities');
    const batch = Array.isArray(data?.users) ? data.users : [];
    users.push(...batch);
    if (batch.length < 1000) return users;
  }
  throw new Error('The internal Supabase user directory exceeds the safety limit.');
}
async function listChatProfiles(url: string, secret: string) {
  const data = await readJson(await fetch(`${url}/rest/v1/chat_profiles?select=id,appwrite_user_id&limit=10000`, {
    headers: adminHeaders(secret), signal: AbortSignal.timeout(12000),
  }), 'Could not load chat profile mappings');
  if (!Array.isArray(data)) throw new Error('Supabase returned an invalid chat profile directory.');
  return data;
}
async function createAuthUser(url: string, secret: string, email: string, password: string, metadata: Record<string, unknown>) {
  const data = await readJson(await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST', headers: adminHeaders(secret),
    body: JSON.stringify({ email, password, email_confirm: true, app_metadata: metadata }),
    signal: AbortSignal.timeout(15000),
  }), 'Could not create the internal chat identity');
  return data?.user || data;
}
async function updateAuthUser(url: string, secret: string, id: string, email: string, password: string, metadata: Record<string, unknown>) {
  const data = await readJson(await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
    method: 'PUT', headers: adminHeaders(secret),
    body: JSON.stringify({ email, password, email_confirm: true, app_metadata: metadata }),
    signal: AbortSignal.timeout(15000),
  }), 'Could not update the internal chat identity');
  return data?.user || data;
}
async function synchronize(url: string, secret: string, employees: any[]) {
  const [users, profiles] = await Promise.all([listAuthUsers(url, secret), listChatProfiles(url, secret)]);
  const usersByAppwriteId = new Map<string, any>();
  const usersById = new Map<string, any>();
  for (const user of users) {
    if (user?.id) usersById.set(user.id, user);
    if (user?.app_metadata?.appwrite_user_id) usersByAppwriteId.set(String(user.app_metadata.appwrite_user_id), user);
  }
  const profilesByAppwriteId = new Map<string, any>(profiles.map((p: any) => [String(p.appwrite_user_id), p]));
  const credentialVersion = (await sha256(secret)).slice(0, 20);
  const profileRows = [];
  const sessions = new Map<string, any>();

  for (const employee of employees) {
    const id = employee.appwrite_user_id;
    const credentials = await internalCredentials(id, secret);
    const previousProfile = profilesByAppwriteId.get(id);
    let user = usersByAppwriteId.get(id) || (previousProfile?.id ? usersById.get(previousProfile.id) : null);
    const metadata = {
      ...(user?.app_metadata || {}),
      identity_provider: 'appwrite',
      app_role: employee.role,
      appwrite_user_id: id,
      display_name: employee.display_name,
      profile_sync: true,
      credential_version: credentialVersion,
    };

    if (!user) {
      try {
        user = await createAuthUser(url, secret, credentials.email, credentials.password, metadata);
      } catch (createError) {
        const refreshed = await listAuthUsers(url, secret);
        user = refreshed.find((candidate: any) => candidate?.email === credentials.email || candidate?.app_metadata?.appwrite_user_id === id);
        if (!user) throw createError;
      }
      if (!user?.id) throw new Error('Supabase Auth did not return the new chat identity ID.');
    } else {
      const old = user.app_metadata || {};
      const changed = user.email !== credentials.email || old.identity_provider !== 'appwrite'
        || old.app_role !== employee.role || old.appwrite_user_id !== id
        || old.display_name !== employee.display_name || old.profile_sync !== true
        || old.credential_version !== credentialVersion;
      if (changed) user = await updateAuthUser(url, secret, user.id, credentials.email, credentials.password, metadata);
    }

    usersByAppwriteId.set(id, user);
    usersById.set(user.id, user);
    sessions.set(id, { email: credentials.email, password: credentials.password });
    profileRows.push({ id: user.id, ...employee });
  }

  const upsert = await fetch(`${url}/rest/v1/chat_profiles?on_conflict=appwrite_user_id`, {
    method: 'POST',
    headers: adminHeaders(secret, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(profileRows), signal: AbortSignal.timeout(20000),
  });
  await readJson(upsert, 'Could not synchronize the verified CRM employee directory');
  return { profileRows, sessions };
}
async function signIn(url: string, publishable: string, email: string, password: string) {
  const data = await readJson(await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: publishable, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(15000),
  }), 'Supabase could not issue the internal CRM chat session');
  if (typeof data?.access_token !== 'string' || !Number.isFinite(Number(data.expires_in))) {
    throw new Error('Supabase Auth returned an invalid chat session.');
  }
  return data;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const appwriteJwt = req.headers.get('x-appwrite-jwt') || '';
  if (appwriteJwt.length < 20 || appwriteJwt.length > 4096) {
    return reply({ error: 'Your CRM session could not be verified. Sign in again.' }, 401);
  }
  try {
    const config = runtime();
    const verified = await verifyAppwrite(appwriteJwt);
    const { profileRows, sessions } = await synchronize(config.url, config.secret, verified.employees);
    const sessionCredentials = sessions.get(verified.currentId);
    if (!sessionCredentials) throw new Error('The verified CRM user could not be mapped to an internal chat identity.');
    const session = await signIn(config.url, config.publishable, sessionCredentials.email, sessionCredentials.password);
    const employees = profileRows.filter((p: any) => p.is_active).map((p: any) => ({
      id: p.id, appwrite_user_id: p.appwrite_user_id, display_name: p.display_name, role: p.role,
    }));
    return reply({ access_token: session.access_token, expires_in: Number(session.expires_in), token_type: session.token_type || 'bearer', employees });
  } catch (error: any) {
    const status = Number(error?.status) || 503;
    console.error('Chat identity bridge failed:', { status, message: String(error?.message || 'Unknown error').slice(0, 260) });
    return reply({ error: String(error?.message || 'Team Chat identity sync failed.').slice(0, 260) }, status);
  }
});
