import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabaseConfig.js';

test('Supabase browser configuration is embedded and uses the connected project publishable key', () => {
  assert.equal(SUPABASE_URL, 'https://nvkhqdixakzwwvuefrjy.supabase.co');
  assert.match(SUPABASE_PUBLISHABLE_KEY, /^sb_publishable_[A-Za-z0-9_-]+$/);
  assert.equal(SUPABASE_PUBLISHABLE_KEY, 'sb_publishable_XVkwd-CBBBOoABm1E4EnFg_NNS_F5l5');
});
