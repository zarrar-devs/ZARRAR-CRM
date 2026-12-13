import { account } from './appwrite';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabaseConfig';

let cachedAccessToken = '';
let cachedUntil = 0;
let cachedEmployees = [];
let tokenRequest = null;
let tokenGeneration = 0;

export function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

export function clearSupabaseAccessToken() {
  tokenGeneration += 1;
  cachedAccessToken = '';
  cachedUntil = 0;
  cachedEmployees = [];
  tokenRequest = null;
}

/**
 * Exchange the existing Appwrite session for a native Supabase Auth session.
 * Supabase Edge Function validates Appwrite and provisions the internal chat
 * identity. No custom OIDC issuer or Vercel identity endpoint is involved.
 */
export async function getSupabaseAccessToken() {
  if (!isSupabaseConfigured()) {
    throw new Error('The embedded Supabase public configuration is incomplete. Check src/lib/supabase.js.');
  }
  if (cachedAccessToken && Date.now() < cachedUntil) return cachedAccessToken;
  if (tokenRequest) return tokenRequest;

  const generation = tokenGeneration;
  const request = (async () => {
    let appwriteJwt;
    try {
      appwriteJwt = await account.createJWT();
    } catch {
      throw new Error('Sign in to the CRM before requesting Supabase access.');
    }
    if (generation !== tokenGeneration) {
      throw new Error('Your CRM session changed. Please retry the request.');
    }
    if (typeof appwriteJwt?.jwt !== 'string' || !appwriteJwt.jwt) {
      throw new Error('Appwrite did not return a valid session token. Please sign in again.');
    }

    const response = await fetch(`${SUPABASE_URL}/functions/v1/chat-identity`, {
      method: 'POST',
      headers: {
        // Edge Function has verify_jwt=false and validates the Appwrite JWT itself.
        // New sb_publishable_* keys are sent only as apikey, never as bearer JWTs.
        apikey: SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json',
        'X-Appwrite-JWT': appwriteJwt.jwt,
      },
      body: '{}',
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.access_token !== 'string') {
      throw new Error(data.error || 'Supabase could not verify your CRM session.');
    }
    if (generation !== tokenGeneration) {
      throw new Error('Your CRM session changed. Please retry the request.');
    }

    const expiresIn = Math.max(60, Number(data.expires_in) || 3600);
    cachedAccessToken = data.access_token;
    cachedUntil = Date.now() + Math.max(30_000, (expiresIn - 90) * 1000);
    cachedEmployees = Array.isArray(data.employees) ? data.employees : [];
    return cachedAccessToken;
  })();
  tokenRequest = request;

  try {
    return await request;
  } finally {
    if (tokenRequest === request) tokenRequest = null;
  }
}

/** Return the verified active employee directory hydrated by the identity bridge. */
export async function getSupabaseEmployeeDirectory() {
  await getSupabaseAccessToken();
  return [...cachedEmployees];
}

/** Small authenticated PostgREST helper for chat-specific Supabase data. */
export async function supabaseFetch(path, options = {}) {
  if (!isSupabaseConfigured()) {
    throw new Error('The embedded Supabase public configuration is incomplete. Check src/lib/supabase.js.');
  }
  const relativePath = String(path || '').replace(/^\/+/, '');
  if (!relativePath || relativePath.startsWith('http') || relativePath.split('/').includes('..')) {
    throw new Error('A valid relative Supabase REST path is required.');
  }

  const token = await getSupabaseAccessToken();
  const headers = new Headers(options.headers || {});
  headers.set('apikey', SUPABASE_PUBLISHABLE_KEY);
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(`${SUPABASE_URL}/rest/v1/${relativePath}`, {
    ...options,
    headers,
    cache: 'no-store',
  });
}


/**
 * Authenticated private Storage upload with browser upload progress events.
 * Uses the same short-lived Appwrite-backed Supabase JWT as REST/Storage fetches.
 */
export async function supabaseStorageUploadWithProgress(path, file, { contentType, onProgress } = {}) {
  if (!isSupabaseConfigured()) {
    throw new Error('The embedded Supabase public configuration is incomplete. Check src/lib/supabase.js.');
  }
  const relativePath = String(path || '').replace(/^\/+/, '');
  if (!relativePath || relativePath.startsWith('http') || relativePath.split('/').includes('..')) {
    throw new Error('A valid relative Supabase Storage path is required.');
  }
  const token = await getSupabaseAccessToken();
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `${SUPABASE_URL}/storage/v1/${relativePath}`);
    request.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.setRequestHeader('Content-Type', contentType || file.type || 'application/octet-stream');
    request.setRequestHeader('x-upsert', 'false');
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    });
    request.addEventListener('load', () => {
      let body = null;
      try { body = request.responseText ? JSON.parse(request.responseText) : null; } catch { body = null; }
      if (request.status >= 200 && request.status < 300) {
        onProgress?.(100);
        resolve(body);
      } else {
        reject(new Error(body?.message || body?.error || `Attachment upload failed (${request.status}).`));
      }
    });
    request.addEventListener('error', () => reject(new Error('Network error while uploading the attachment.')));
    request.addEventListener('abort', () => reject(new Error('Attachment upload was cancelled.')));
    request.send(file);
  });
}

/**
 * Supabase TUS upload for files larger than 6 MiB. Uses 6 MiB PATCH chunks,
 * retries transient chunk failures, and sends the original file bytes only.
 */
export async function supabaseStorageResumableUploadWithProgress(objectPath, file, { contentType, onProgress } = {}) {
  if (!isSupabaseConfigured()) throw new Error('The embedded Supabase public configuration is incomplete.');
  const normalizedPath = String(objectPath || '').replace(/^\/+/, '');
  if (!normalizedPath || normalizedPath.startsWith('http') || normalizedPath.split('/').includes('..')) {
    throw new Error('A valid relative Supabase Storage object path is required.');
  }
  const token = await getSupabaseAccessToken();
  const projectHost = new URL(SUPABASE_URL).hostname.replace(/\.supabase\.co$/i, '');
  if (!projectHost || projectHost === new URL(SUPABASE_URL).hostname) throw new Error('Could not resolve the direct Supabase Storage upload host.');
  const endpoint = `https://${projectHost}.storage.supabase.co/storage/v1/upload/resumable`;
  const mime = contentType || file.type || 'application/octet-stream';
  const encodeMetadata = (value) => {
    const bytes = new TextEncoder().encode(String(value));
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary);
  };
  const metadata = [
    ['bucketName', 'chat-attachments'],
    ['objectName', normalizedPath],
    ['contentType', mime],
    ['cacheControl', '3600'],
    ['metadata', JSON.stringify({ originalSizeBytes: file.size, originalName: file.name })],
  ].map(([key, value]) => `${key} ${encodeMetadata(value)}`).join(',');

  const createRequest = new XMLHttpRequest();
  const location = await new Promise((resolve, reject) => {
    createRequest.open('POST', endpoint);
    createRequest.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
    createRequest.setRequestHeader('Authorization', `Bearer ${token}`);
    createRequest.setRequestHeader('Tus-Resumable', '1.0.0');
    createRequest.setRequestHeader('Upload-Length', String(file.size));
    createRequest.setRequestHeader('Upload-Metadata', metadata);
    createRequest.setRequestHeader('x-upsert', 'false');
    createRequest.addEventListener('load', () => {
      if (createRequest.status >= 200 && createRequest.status < 300) {
        const value = createRequest.getResponseHeader('Location');
        if (!value) return reject(new Error('Supabase did not return a resumable upload URL.'));
        return resolve(new URL(value, endpoint).toString());
      }
      let body = null;
      try { body = JSON.parse(createRequest.responseText || '{}'); } catch { body = null; }
      reject(new Error(body?.message || body?.error || `Could not start resumable upload (${createRequest.status}).`));
    });
    createRequest.addEventListener('error', () => reject(new Error('Network error while starting the resumable upload.')));
    createRequest.addEventListener('abort', () => reject(new Error('Resumable upload was cancelled.')));
    createRequest.send(null);
  });

  const getServerOffset = () => new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('HEAD', location);
    request.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.setRequestHeader('Tus-Resumable', '1.0.0');
    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) {
        const value = Number(request.getResponseHeader('Upload-Offset'));
        return Number.isFinite(value) && value >= 0 && value <= file.size
          ? resolve(value)
          : reject(new Error('Supabase returned an invalid resumable upload offset.'));
      }
      reject(new Error(`Could not resume file transfer (${request.status}).`));
    });
    request.addEventListener('error', () => reject(new Error('Could not check the resumable upload position.')));
    request.send(null);
  });

  const chunkSize = 6 * 1024 * 1024;
  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + chunkSize);
    const chunk = file.slice(offset, end);
    let attempt = 0;
    while (true) {
      try {
        await new Promise((resolve, reject) => {
          const request = new XMLHttpRequest();
          request.open('PATCH', location);
          request.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
          request.setRequestHeader('Authorization', `Bearer ${token}`);
          request.setRequestHeader('Tus-Resumable', '1.0.0');
          request.setRequestHeader('Upload-Offset', String(offset));
          request.setRequestHeader('Content-Type', 'application/offset+octet-stream');
          request.upload.addEventListener('progress', (event) => {
            if (event.lengthComputable && typeof onProgress === 'function') {
              onProgress(Math.min(100, Math.round(((offset + event.loaded) / file.size) * 100)));
            }
          });
          request.addEventListener('load', () => {
            if (request.status >= 200 && request.status < 300) {
              const nextOffset = Number(request.getResponseHeader('Upload-Offset'));
              if (!Number.isFinite(nextOffset) || nextOffset !== end) {
                return reject(new Error('Resumable upload offset did not match the transferred file bytes.'));
              }
              return resolve();
            }
            let body = null;
            try { body = JSON.parse(request.responseText || '{}'); } catch { body = null; }
            reject(new Error(body?.message || body?.error || `File chunk upload failed (${request.status}).`));
          });
          request.addEventListener('error', () => reject(new Error('Network error while uploading a file chunk.')));
          request.addEventListener('abort', () => reject(new Error('File upload was cancelled.')));
          request.send(chunk);
        });
        offset = end;
        onProgress?.(Math.min(100, Math.round((offset / file.size) * 100)));
        break;
      } catch (error) {
        attempt += 1;
        const serverOffset = await getServerOffset().catch(() => null);
        if (serverOffset !== null && serverOffset > offset) {
          // The server may have committed the previous PATCH before the network
          // response was lost. Resume at the exact byte offset it reports.
          offset = serverOffset;
          onProgress?.(Math.min(100, Math.round((offset / file.size) * 100)));
          break;
        }
        if (attempt >= 3) throw error;
        await new Promise((resolve) => window.setTimeout(resolve, attempt * 1200));
      }
    }
  }
  return { path: normalizedPath, size: file.size };
}

/** Authenticated private Storage API access, using the same short-lived Appwrite-backed JWT. */
export async function supabaseStorageFetch(path, options = {}) {
  if (!isSupabaseConfigured()) {
    throw new Error('The embedded Supabase public configuration is incomplete. Check src/lib/supabase.js.');
  }
  const relativePath = String(path || '').replace(/^\/+/, '');
  if (!relativePath || relativePath.startsWith('http') || relativePath.split('/').includes('..')) {
    throw new Error('A valid relative Supabase Storage path is required.');
  }
  const token = await getSupabaseAccessToken();
  const headers = new Headers(options.headers || {});
  headers.set('apikey', SUPABASE_PUBLISHABLE_KEY);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${SUPABASE_URL}/storage/v1/${relativePath}`, {
    ...options, headers, cache: 'no-store',
  });
}
