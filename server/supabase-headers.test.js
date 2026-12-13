import test from 'node:test';
import assert from 'node:assert/strict';
import { supabaseServiceHeaders } from './supabase-headers.js';

test('opaque Supabase secret API keys are only sent as apikey, not a bearer JWT', () => {
  const headers = supabaseServiceHeaders('sb_secret_example');
  assert.deepEqual(headers, { apikey: 'sb_secret_example' });
  assert.equal(Object.hasOwn(headers, 'Authorization'), false);
});

test('legacy service_role JWT keys are also sent as Authorization bearer tokens', () => {
  const key = 'eyJhbGciOiJIUzI1NiJ9.legacy-service-role';
  assert.deepEqual(supabaseServiceHeaders(key), {
    apikey: key,
    Authorization: `Bearer ${key}`,
  });
});

test('rejects empty server-side API keys', () => {
  assert.throws(() => supabaseServiceHeaders(''), /required/);
});
