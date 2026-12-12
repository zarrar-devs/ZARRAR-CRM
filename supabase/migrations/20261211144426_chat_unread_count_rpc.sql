BEGIN;

-- This invoker-only RPC can be installed before chat_members/chat_messages exist.
-- It returns zero until those tables are added by the Team Chat database migration.
CREATE OR REPLACE FUNCTION public.chat_unread_count()
RETURNS bigint
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog
AS $function$
DECLARE
  current_profile uuid;
  unread_total bigint := 0;
BEGIN
  current_profile := auth.uid();
  IF current_profile IS NULL
     OR (auth.jwt() -> 'app_metadata' ->> 'identity_provider') IS DISTINCT FROM 'appwrite'
     OR to_regclass('public.chat_members') IS NULL
     OR to_regclass('public.chat_messages') IS NULL THEN
    RETURN 0;
  END IF;

  -- Dynamic SQL avoids binding this function to the future chat table definitions.
  -- SECURITY INVOKER is deliberate: the caller's RLS policies remain in force.
  EXECUTE $sql$
    SELECT count(*)::bigint
      FROM public.chat_members AS member
      JOIN public.chat_messages AS message
        ON message.conversation_id = member.conversation_id
     WHERE member.profile_id = $1
       AND message.sender_id <> $1
       AND message.created_at > coalesce(member.last_read_at, member.joined_at, '-infinity'::timestamptz)
       AND message.deleted_at IS NULL
  $sql$
  INTO unread_total
  USING current_profile;

  RETURN coalesce(unread_total, 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_unread_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_unread_count() TO authenticated;

COMMENT ON FUNCTION public.chat_unread_count() IS
  'Counts unread non-self messages for auth.uid() using invoker permissions and chat table RLS.';

COMMIT;
