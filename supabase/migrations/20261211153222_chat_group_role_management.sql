BEGIN;
CREATE OR REPLACE FUNCTION chat_private.chat_set_group_member_role(
  p_conversation_id uuid,
  p_profile_id uuid,
  p_member_role text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_role text;
BEGIN
  IF NOT chat_private.is_active_chat_user() THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT member.member_role
    INTO v_actor_role
    FROM public.chat_members AS member
    JOIN public.chat_conversations AS conversation
      ON conversation.id = member.conversation_id
   WHERE member.conversation_id = p_conversation_id
     AND member.profile_id = auth.uid()
     AND conversation.type = 'group';
  IF v_actor_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only the group owner can promote or demote administrators.' USING ERRCODE = '42501';
  END IF;
  IF p_profile_id = auth.uid() THEN
    RAISE EXCEPTION 'The group owner role cannot be changed here.' USING ERRCODE = '42501';
  END IF;
  IF p_member_role NOT IN ('admin', 'member') THEN
    RAISE EXCEPTION 'Group members can only be assigned admin or member roles.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.chat_members
     SET member_role = p_member_role
   WHERE conversation_id = p_conversation_id
     AND profile_id = p_profile_id
     AND member_role <> 'owner';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected group member was not found.' USING ERRCODE = '22023';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION chat_private.chat_set_group_member_role(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION chat_private.chat_set_group_member_role(uuid,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_set_group_member_role(
  p_conversation_id uuid,
  p_profile_id uuid,
  p_member_role text
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT chat_private.chat_set_group_member_role(p_conversation_id,p_profile_id,p_member_role);
$function$;
REVOKE ALL ON FUNCTION public.chat_set_group_member_role(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_set_group_member_role(uuid,uuid,text) TO authenticated;
COMMIT;
