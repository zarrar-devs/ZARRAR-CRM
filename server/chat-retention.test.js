import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/chat-retention.js';

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    json(value) { this.body = value; return this; },
  };
}

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

function restore() {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
}

test('retention rejects requests without the configured cron bearer token', async () => {
  process.env.CRON_SECRET = 'test-secret';
  const res = responseRecorder();
  await handler({ method: 'GET', headers: { authorization: 'Bearer wrong' } }, res);
  assert.equal(res.statusCode, 401);
  restore();
});

test('retention removes expired and orphaned Storage objects before deleting old messages', async () => {
  process.env.CRON_SECRET = 'test-secret';
  process.env.SUPABASE_URL = 'https://supabase.example';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  let candidateCalls = 0;
  const calls = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, options });
    if (url.endsWith('/rest/v1/rpc/chat_retention_candidates')) {
      candidateCalls += 1;
      return new Response(JSON.stringify(candidateCalls === 1 ? [
        { message_id: 'message-1', object_path: 'conversation-1/message-1/a.jpg' },
        { message_id: 'message-1', object_path: 'conversation-1/message-1/b.pdf' },
        { message_id: null, object_path: 'orphan-conversation/orphan-message/old.txt' },
      ] : []), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/storage/v1/object/chat-attachments')) return new Response('', { status: 200 });
    if (url.includes('/rest/v1/chat_messages?')) return new Response(null, { status: 204 });
    throw new Error(`Unexpected cleanup request: ${url}`);
  };

  const res = responseRecorder();
  await handler({ method: 'GET', headers: { authorization: 'Bearer test-secret' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    ok: true,
    morePending: false,
    retentionDays: 60,
    removedMessages: 1,
    removedFiles: 3,
    batches: 1,
    cutoff: res.body.cutoff,
  });
  assert.equal(candidateCalls, 2);
  assert.match(calls[0].url, /rpc\/chat_retention_candidates$/);
  assert.match(calls[1].url, /storage\/v1\/object\/chat-attachments$/);
  assert.match(calls[2].url, /rest\/v1\/chat_messages\?/);
  assert.equal(JSON.parse(calls[1].options.body).prefixes.length, 3);
  assert.match(calls[1].options.headers.apikey, /^sb_secret_/);
  assert.equal(calls[1].options.headers.Authorization, undefined);
  restore();
});

test('retention leaves expired message rows intact when Storage deletion fails for retry', async () => {
  process.env.CRON_SECRET = 'test-secret';
  process.env.SUPABASE_URL = 'https://supabase.example';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/rest/v1/rpc/chat_retention_candidates')) {
      return new Response(JSON.stringify([
        { message_id: 'message-2', object_path: 'conversation-2/message-2/a.jpg' },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/storage/v1/object/chat-attachments')) return new Response('fail', { status: 500 });
    throw new Error(`Unexpected cleanup request: ${url}`);
  };

  const res = responseRecorder();
  await handler({ method: 'POST', headers: { authorization: 'Bearer test-secret' } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(calls.some((url) => url.includes('/rest/v1/chat_messages?')), false);
  restore();
});
