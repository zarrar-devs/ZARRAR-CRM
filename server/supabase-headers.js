/**
 * Build headers for server-only privileged PostgREST operations.
 * Opaque sb_secret_* keys authenticate through `apikey`; legacy service_role
 * keys are JWTs and also need the Authorization bearer header.
 */
export function supabaseServiceHeaders(serverKey) {
  if (typeof serverKey !== 'string' || !serverKey.trim()) {
    throw new Error('A Supabase server API key is required.');
  }
  return {
    apikey: serverKey,
    ...(serverKey.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${serverKey}` }),
  };
}
