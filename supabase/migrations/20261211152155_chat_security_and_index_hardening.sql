BEGIN;

DROP POLICY IF EXISTS chat_profiles_require_appwrite_bridge ON public.chat_profiles;
CREATE POLICY chat_profiles_require_appwrite_bridge ON public.chat_profiles
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'identity_provider') = 'appwrite');

DROP POLICY IF EXISTS chat_notification_preferences_select_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_select_self ON public.chat_notification_preferences FOR SELECT TO authenticated
  USING (profile_id=(SELECT auth.uid()) AND ((SELECT auth.jwt())->'app_metadata'->>'identity_provider')='appwrite');
DROP POLICY IF EXISTS chat_notification_preferences_insert_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_insert_self ON public.chat_notification_preferences FOR INSERT TO authenticated
  WITH CHECK (profile_id=(SELECT auth.uid()) AND ((SELECT auth.jwt())->'app_metadata'->>'identity_provider')='appwrite');
DROP POLICY IF EXISTS chat_notification_preferences_update_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_update_self ON public.chat_notification_preferences FOR UPDATE TO authenticated
  USING (profile_id=(SELECT auth.uid()) AND ((SELECT auth.jwt())->'app_metadata'->>'identity_provider')='appwrite')
  WITH CHECK (profile_id=(SELECT auth.uid()) AND ((SELECT auth.jwt())->'app_metadata'->>'identity_provider')='appwrite');
DROP POLICY IF EXISTS chat_notification_preferences_delete_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_delete_self ON public.chat_notification_preferences FOR DELETE TO authenticated
  USING (profile_id=(SELECT auth.uid()) AND ((SELECT auth.jwt())->'app_metadata'->>'identity_provider')='appwrite');

CREATE INDEX IF NOT EXISTS chat_attachments_conversation_created_idx ON public.chat_attachments(conversation_id,created_at DESC);
CREATE INDEX IF NOT EXISTS chat_attachments_uploaded_by_idx ON public.chat_attachments(uploaded_by);
CREATE INDEX IF NOT EXISTS chat_conversations_created_by_idx ON public.chat_conversations(created_by);
CREATE INDEX IF NOT EXISTS chat_messages_reply_to_idx ON public.chat_messages(reply_to_message_id);
CREATE INDEX IF NOT EXISTS chat_reactions_profile_idx ON public.chat_reactions(profile_id);

CREATE OR REPLACE FUNCTION chat_private.chat_get_or_create_direct(p_other_profile_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_me uuid:=auth.uid(); v_key text; v_conversation uuid;
BEGIN
 IF NOT chat_private.is_active_chat_user() THEN RAISE EXCEPTION 'An active CRM employee session is required.' USING ERRCODE='42501'; END IF;
 IF p_other_profile_id IS NULL OR p_other_profile_id=v_me THEN RAISE EXCEPTION 'Choose another active employee.' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_profiles WHERE id=p_other_profile_id AND is_active) THEN RAISE EXCEPTION 'The selected employee is not active.' USING ERRCODE='22023'; END IF;
 v_key:=CASE WHEN v_me::text<p_other_profile_id::text THEN v_me::text||':'||p_other_profile_id::text ELSE p_other_profile_id::text||':'||v_me::text END;
 INSERT INTO public.chat_conversations(type,name,created_by,direct_key) VALUES('direct',NULL,v_me,v_key) ON CONFLICT(direct_key) DO NOTHING;
 SELECT id INTO v_conversation FROM public.chat_conversations WHERE direct_key=v_key;
 INSERT INTO public.chat_members(conversation_id,profile_id,member_role) VALUES(v_conversation,v_me,'member'),(v_conversation,p_other_profile_id,'member') ON CONFLICT(conversation_id,profile_id) DO NOTHING;
 RETURN v_conversation;
END;
$function$;

CREATE OR REPLACE FUNCTION chat_private.chat_create_group(p_name text,p_member_ids uuid[] DEFAULT '{}')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_me uuid:=auth.uid(); v_name text:=btrim(coalesce(p_name,'')); v_conversation uuid;
 v_requested integer:=(SELECT count(DISTINCT requested.member_id) FROM unnest(coalesce(p_member_ids,ARRAY[]::uuid[])) AS requested(member_id)); v_found integer;
BEGIN
 IF NOT chat_private.is_active_chat_user() THEN RAISE EXCEPTION 'An active CRM employee session is required.' USING ERRCODE='42501'; END IF;
 IF length(v_name) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Group name must contain 1 to 80 characters.' USING ERRCODE='22023'; END IF;
 IF v_requested>49 THEN RAISE EXCEPTION 'A group can contain at most 50 members.' USING ERRCODE='22023'; END IF;
 SELECT count(DISTINCT p.id) INTO v_found FROM public.chat_profiles p WHERE p.id=ANY(coalesce(p_member_ids,ARRAY[]::uuid[])) AND p.id<>v_me AND p.is_active;
 IF v_found<>v_requested THEN RAISE EXCEPTION 'One or more selected employees are not active.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.chat_conversations(type,name,created_by) VALUES('group',v_name,v_me) RETURNING id INTO v_conversation;
 INSERT INTO public.chat_members(conversation_id,profile_id,member_role) VALUES(v_conversation,v_me,'owner');
 INSERT INTO public.chat_members(conversation_id,profile_id,member_role)
 SELECT v_conversation,p.id,'member' FROM public.chat_profiles p WHERE p.id=ANY(coalesce(p_member_ids,ARRAY[]::uuid[])) AND p.id<>v_me AND p.is_active
 ON CONFLICT(conversation_id,profile_id) DO NOTHING;
 RETURN v_conversation;
END;
$function$;

CREATE OR REPLACE FUNCTION chat_private.chat_add_group_member(p_conversation_id uuid,p_profile_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 IF NOT chat_private.is_group_admin(p_conversation_id) THEN RAISE EXCEPTION 'Only group owners and admins can add members.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_profiles WHERE id=p_profile_id AND is_active) THEN RAISE EXCEPTION 'The selected employee is not active.' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_conversations WHERE id=p_conversation_id AND type='group') THEN RAISE EXCEPTION 'This operation is available only in group conversations.' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_members WHERE conversation_id=p_conversation_id AND profile_id=p_profile_id) AND (SELECT count(*) FROM public.chat_members WHERE conversation_id=p_conversation_id)>=50 THEN RAISE EXCEPTION 'A group can contain at most 50 members.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.chat_members(conversation_id,profile_id,member_role) VALUES(p_conversation_id,p_profile_id,'member') ON CONFLICT(conversation_id,profile_id) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION chat_private.chat_remove_group_member(p_conversation_id uuid,p_profile_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor_role text; v_target_role text;
BEGIN
 IF NOT chat_private.is_active_chat_user() THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.chat_conversations WHERE id=p_conversation_id AND type='group') THEN RAISE EXCEPTION 'This operation is available only in group conversations.' USING ERRCODE='22023'; END IF;
 SELECT member_role INTO v_actor_role FROM public.chat_members WHERE conversation_id=p_conversation_id AND profile_id=auth.uid();
 SELECT member_role INTO v_target_role FROM public.chat_members WHERE conversation_id=p_conversation_id AND profile_id=p_profile_id;
 IF v_target_role IS NULL THEN RETURN; END IF;
 IF p_profile_id=auth.uid() AND v_target_role<>'owner' THEN DELETE FROM public.chat_members WHERE conversation_id=p_conversation_id AND profile_id=p_profile_id; RETURN; END IF;
 IF coalesce(v_actor_role,'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Only group owners and admins can remove another member.' USING ERRCODE='42501'; END IF;
 IF v_target_role='owner' THEN RAISE EXCEPTION 'The group owner cannot be removed.' USING ERRCODE='42501'; END IF;
 IF v_actor_role='admin' AND v_target_role<>'member' THEN RAISE EXCEPTION 'Admins cannot remove another group admin.' USING ERRCODE='42501'; END IF;
 DELETE FROM public.chat_members WHERE conversation_id=p_conversation_id AND profile_id=p_profile_id;
END;
$function$;

CREATE OR REPLACE FUNCTION chat_private.chat_rename_group(p_conversation_id uuid,p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_name text:=btrim(coalesce(p_name,''));
BEGIN
 IF NOT chat_private.is_group_admin(p_conversation_id) THEN RAISE EXCEPTION 'Only group owners and admins can rename this group.' USING ERRCODE='42501'; END IF;
 IF length(v_name) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Group name must contain 1 to 80 characters.' USING ERRCODE='22023'; END IF;
 UPDATE public.chat_conversations SET name=v_name WHERE id=p_conversation_id AND type='group';
END;
$function$;

CREATE OR REPLACE FUNCTION chat_private.chat_mark_read(p_conversation_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_read_at timestamptz:=now();
BEGIN
 IF NOT chat_private.is_active_chat_user() THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE='42501'; END IF;
 UPDATE public.chat_members SET last_read_at=v_read_at WHERE conversation_id=p_conversation_id AND profile_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'You are not a member of this conversation.' USING ERRCODE='42501'; END IF;
 RETURN v_read_at;
END;
$function$;

REVOKE ALL ON FUNCTION chat_private.chat_get_or_create_direct(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION chat_private.chat_create_group(text,uuid[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION chat_private.chat_add_group_member(uuid,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION chat_private.chat_remove_group_member(uuid,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION chat_private.chat_rename_group(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION chat_private.chat_mark_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION chat_private.chat_get_or_create_direct(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.chat_create_group(text,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.chat_add_group_member(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.chat_remove_group_member(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.chat_rename_group(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.chat_mark_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_get_or_create_direct(p_other_profile_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $function$ SELECT chat_private.chat_get_or_create_direct(p_other_profile_id); $function$;
CREATE OR REPLACE FUNCTION public.chat_create_group(p_name text,p_member_ids uuid[] DEFAULT '{}')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $function$ SELECT chat_private.chat_create_group(p_name,p_member_ids); $function$;
CREATE OR REPLACE FUNCTION public.chat_add_group_member(p_conversation_id uuid,p_profile_id uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $function$ SELECT chat_private.chat_add_group_member(p_conversation_id,p_profile_id); $function$;
CREATE OR REPLACE FUNCTION public.chat_remove_group_member(p_conversation_id uuid,p_profile_id uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $function$ SELECT chat_private.chat_remove_group_member(p_conversation_id,p_profile_id); $function$;
CREATE OR REPLACE FUNCTION public.chat_rename_group(p_conversation_id uuid,p_name text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $function$ SELECT chat_private.chat_rename_group(p_conversation_id,p_name); $function$;
CREATE OR REPLACE FUNCTION public.chat_mark_read(p_conversation_id uuid)
RETURNS timestamptz LANGUAGE sql SECURITY INVOKER SET search_path='' AS $function$ SELECT chat_private.chat_mark_read(p_conversation_id); $function$;

REVOKE ALL ON FUNCTION public.chat_get_or_create_direct(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_create_group(text,uuid[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_add_group_member(uuid,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_remove_group_member(uuid,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_rename_group(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_mark_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.chat_get_or_create_direct(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_create_group(text,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_add_group_member(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_remove_group_member(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_rename_group(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_mark_read(uuid) TO authenticated;

COMMIT;
