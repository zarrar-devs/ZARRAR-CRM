CREATE OR REPLACE FUNCTION public.chat_retention_candidates(p_cutoff timestamptz, p_limit integer DEFAULT 500)
RETURNS TABLE(message_id uuid, object_path text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  WITH expired AS (
    SELECT message.id, message.conversation_id
    FROM public.chat_messages AS message
    WHERE message.created_at < p_cutoff
    ORDER BY message.created_at ASC, message.id ASC
    LIMIT greatest(1, least(coalesce(p_limit, 500), 500))
  ),
  expired_files AS (
    SELECT expired.id AS message_id, object.name AS object_path
    FROM expired
    LEFT JOIN storage.objects AS object
      ON object.bucket_id = 'chat-attachments'
     AND object.name LIKE expired.conversation_id::text || '/' || expired.id::text || '/%'
  ),
  orphan_files AS (
    SELECT NULL::uuid AS message_id, object.name AS object_path
    FROM storage.objects AS object
    WHERE object.bucket_id = 'chat-attachments'
      AND object.created_at < p_cutoff
      AND NOT EXISTS (
        SELECT 1
        FROM public.chat_messages AS message
        WHERE object.name LIKE message.conversation_id::text || '/' || message.id::text || '/%'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.chat_attachments AS attachment
        WHERE attachment.object_path = object.name
      )
    ORDER BY object.created_at ASC, object.name ASC
    LIMIT greatest(1, least(coalesce(p_limit, 500), 500))
  )
  SELECT message_id, object_path FROM expired_files
  UNION ALL
  SELECT message_id, object_path FROM orphan_files;
$function$;
REVOKE ALL ON FUNCTION public.chat_retention_candidates(timestamptz,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_retention_candidates(timestamptz,integer) TO service_role;
COMMENT ON FUNCTION public.chat_retention_candidates(timestamptz,integer) IS
  'Service-role-only candidate listing for the 60-day cleanup job, including expired message files and old orphaned Storage objects.';
