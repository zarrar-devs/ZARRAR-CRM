BEGIN;
REVOKE UPDATE ON public.chat_conversations FROM authenticated;
DROP POLICY IF EXISTS chat_conversations_group_admin_update ON public.chat_conversations;
REVOKE UPDATE ON public.chat_messages FROM authenticated;
GRANT UPDATE (content, deleted_at) ON public.chat_messages TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_list_conversations()
RETURNS TABLE (
  conversation_id uuid, type text, name varchar, created_at timestamptz,
  last_message_at timestamptz, member_role text, last_read_at timestamptz,
  muted_until timestamptz, unread_count bigint, last_message_id uuid,
  last_message_content varchar, last_message_sender_id uuid,
  last_message_created_at timestamptz, last_message_deleted_at timestamptz
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $function$
  SELECT conversation.id, conversation.type, conversation.name, conversation.created_at,
    conversation.last_message_at, member.member_role, member.last_read_at, member.muted_until,
    (SELECT count(*)::bigint FROM public.chat_messages AS unread
      WHERE unread.conversation_id = conversation.id
        AND unread.sender_id <> (SELECT auth.uid())
        AND unread.created_at > coalesce(member.last_read_at, member.joined_at)
        AND unread.deleted_at IS NULL),
    latest.id, latest.content, latest.sender_id, latest.created_at, latest.deleted_at
  FROM public.chat_members AS member
  JOIN public.chat_conversations AS conversation ON conversation.id = member.conversation_id
  LEFT JOIN LATERAL (
    SELECT message.id, message.content, message.sender_id, message.created_at, message.deleted_at
    FROM public.chat_messages AS message
    WHERE message.conversation_id = conversation.id
    ORDER BY message.created_at DESC, message.id DESC LIMIT 1
  ) AS latest ON true
  WHERE member.profile_id = (SELECT auth.uid())
  ORDER BY conversation.last_message_at DESC, conversation.created_at DESC;
$function$;
REVOKE ALL ON FUNCTION public.chat_list_conversations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_list_conversations() TO authenticated;

DROP POLICY IF EXISTS chat_messages_member_insert ON public.chat_messages;
CREATE POLICY chat_messages_member_insert ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (
    chat_private.is_active_chat_user()
    AND sender_id = (SELECT auth.uid())
    AND chat_private.is_member(conversation_id)
    AND length(content) <= 5000
    AND (reply_to_message_id IS NULL OR EXISTS (
      SELECT 1 FROM public.chat_messages AS reply
      WHERE reply.id = chat_messages.reply_to_message_id
        AND reply.conversation_id = chat_messages.conversation_id
    ))
  );

DROP POLICY IF EXISTS chat_reactions_owner_delete ON public.chat_reactions;
CREATE POLICY chat_reactions_owner_delete ON public.chat_reactions
  FOR DELETE TO authenticated USING (
    profile_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.chat_messages AS message
      WHERE message.id = chat_reactions.message_id
        AND chat_private.is_member(message.conversation_id)
    )
  );
COMMIT;
