CREATE OR REPLACE FUNCTION public.chat_add_group_member(p_conversation_id uuid,p_profile_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
 IF NOT chat_private.is_group_admin(p_conversation_id) THEN
   RAISE EXCEPTION 'Only group owners and admins can add members.' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_profiles WHERE id=p_profile_id AND is_active) THEN
   RAISE EXCEPTION 'The selected employee is not active.' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_conversations WHERE id=p_conversation_id AND type='group') THEN
   RAISE EXCEPTION 'This operation is available only in group conversations.' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_members WHERE conversation_id=p_conversation_id AND profile_id=p_profile_id)
    AND (SELECT count(*) FROM public.chat_members WHERE conversation_id=p_conversation_id)>=50 THEN
   RAISE EXCEPTION 'A group can contain at most 50 members.' USING ERRCODE='22023';
 END IF;
 INSERT INTO public.chat_members(conversation_id,profile_id,member_role)
 VALUES(p_conversation_id,p_profile_id,'member')
 ON CONFLICT(conversation_id,profile_id) DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat_add_group_member(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_add_group_member(uuid,uuid) TO authenticated;
