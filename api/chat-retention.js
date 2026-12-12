import { supabaseServiceHeaders } from '../server/supabase-headers.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 500;

function send(res, status, payload) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.json(payload);
}
function headerValue(value) { return Array.isArray(value) ? value[0] : value; }
function sameSecret(req) {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const supplied = String(headerValue(req.headers.authorization) || '').replace(/^Bearer\s+/i, '');
  return supplied.length === expected.length && supplied === expected;
}

/** Daily Vercel Cron. Expired and orphaned Storage objects are removed before expired message rows. */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!sameSecret(req)) return send(res, 401, { error: 'Unauthorized.' });

  const baseUrl = String(process.env.SUPABASE_URL || 'https://nvkhqdixakzwwvuefrjy.supabase.co').replace(/\/$/, '');
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!baseUrl || !secret) return send(res, 503, { error: 'Retention cleanup is not configured.' });
  const headers = { ...supabaseServiceHeaders(secret), 'Content-Type': 'application/json' };
  const cutoff = new Date(Date.now() - 60 * DAY_MS).toISOString();
  let removedMessages = 0;
  let removedFiles = 0;
  let batches = 0;

  try {
    while (batches < 100) {
      const candidateResponse = await fetch(`${baseUrl}/rest/v1/rpc/chat_retention_candidates`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ p_cutoff: cutoff, p_limit: BATCH_SIZE }),
        signal: AbortSignal.timeout(12000),
      });
      if (!candidateResponse.ok) throw new Error(`Could not list expired chat cleanup candidates (${candidateResponse.status}).`);
      const candidates = await candidateResponse.json();
      if (!Array.isArray(candidates) || candidates.length === 0) break;
      const ids = [...new Set(candidates.map((candidate) => candidate.message_id).filter(Boolean))];
      const paths = [...new Set(candidates.map((candidate) => candidate.object_path).filter(Boolean))];

      if (paths.length) {
        const storageResponse = await fetch(`${baseUrl}/storage/v1/object/chat-attachments`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ prefixes: paths }),
          signal: AbortSignal.timeout(20000),
        });
        if (!storageResponse.ok) throw new Error(`Storage cleanup failed (${storageResponse.status}); message rows were retained for retry.`);
        removedFiles += paths.length;
      }

      if (ids.length) {
        const deleteUrl = new URL(`${baseUrl}/rest/v1/chat_messages`);
        deleteUrl.searchParams.set('id', `in.(${ids.join(',')})`);
        const deleteResponse = await fetch(deleteUrl, {
          method: 'DELETE', headers: { ...headers, Prefer: 'return=minimal' },
          signal: AbortSignal.timeout(12000),
        });
        if (!deleteResponse.ok) throw new Error(`Expired messages could not be deleted (${deleteResponse.status}).`);
        removedMessages += ids.length;
      }
      batches += 1;
    }
  } catch (error) {
    console.error('Chat retention cleanup failed:', { message: String(error?.message || 'unknown error'), removedMessages, removedFiles, batches });
    return send(res, 503, { error: 'Retention cleanup was interrupted and can be safely retried.', removedMessages, removedFiles, batches });
  }

  const morePending = batches >= 100;
  if (morePending) {
    console.warn('Chat retention cleanup batch limit reached; remaining candidates will be picked up by the next scheduled run.', { removedMessages, removedFiles, batches, cutoff });
    return send(res, 503, { ok: false, morePending: true, retentionDays: 60, removedMessages, removedFiles, batches, cutoff });
  }
  console.info('Chat retention cleanup completed:', { removedMessages, removedFiles, batches, cutoff });
  return send(res, 200, { ok: true, morePending: false, retentionDays: 60, removedMessages, removedFiles, batches, cutoff });
}
