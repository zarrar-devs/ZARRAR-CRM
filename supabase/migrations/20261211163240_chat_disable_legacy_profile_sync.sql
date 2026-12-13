BEGIN;

-- Team Chat now syncs Appwrite employees through the server-only chat-identity
-- Edge Function. These old signed-OIDC RPCs are retained in migration history
-- for reproducibility but are no longer part of the current auth path.
REVOKE ALL ON FUNCTION public.chat_sync_my_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_sync_employee_directory(jsonb) FROM PUBLIC, anon, authenticated;

COMMIT;
