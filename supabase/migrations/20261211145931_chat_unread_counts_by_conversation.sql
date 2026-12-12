CREATE OR REPLACE FUNCTION public.chat_unread_counts_by_conversation()
RETURNS TABLE(conversation_id uuid, unread_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT member.conversation_id, count(message.id)::bigint
  FROM public.chat_members AS member
  LEFT JOIN public.chat_messages AS message
    ON message.conversation_id = member.conversation_id
   AND message.sender_id <> (SELECT auth.uid())
   AND message.deleted_at IS NULL
   AND message.created_at > coalesce(member.last_read_at, member.joined_at)
  WHERE member.profile_id = (SELECT auth.uid())
  GROUP BY member.conversation_id;
$function$;
REVOKE ALL ON FUNCTION public.chat_unread_counts_by_conversation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_unread_counts_by_conversation() TO authenticated;
