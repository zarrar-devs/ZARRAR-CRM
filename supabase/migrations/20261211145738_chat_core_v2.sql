BEGIN;

CREATE SCHEMA IF NOT EXISTS chat_private;
REVOKE ALL ON SCHEMA chat_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA chat_private TO authenticated;

CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('direct', 'group')),
  name varchar(80),
  created_by uuid REFERENCES public.chat_profiles(id) ON DELETE SET NULL,
  direct_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_conversations_type_name_check CHECK (
    (type = 'direct' AND name IS NULL AND direct_key IS NOT NULL)
    OR (type = 'group' AND length(btrim(name)) BETWEEN 1 AND 80 AND direct_key IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.chat_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.chat_profiles(id) ON DELETE CASCADE,
  member_role text NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz NOT NULL DEFAULT now(),
  muted_until timestamptz,
  CONSTRAINT chat_members_once UNIQUE (conversation_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.chat_profiles(id) ON DELETE RESTRICT,
  content varchar(5000) NOT NULL DEFAULT '',
  reply_to_message_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  CONSTRAINT chat_messages_content_length CHECK (length(content) <= 5000)
);

CREATE TABLE IF NOT EXISTS public.chat_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES public.chat_profiles(id) ON DELETE RESTRICT,
  bucket_id text NOT NULL DEFAULT 'chat-attachments' CHECK (bucket_id = 'chat-attachments'),
  object_path text NOT NULL UNIQUE,
  file_name varchar(255) NOT NULL,
  mime_type varchar(120) NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_attachments_allowed_mime CHECK (mime_type IN (
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv', 'text/plain'
  )),
  CONSTRAINT chat_attachments_object_path_check CHECK (object_path ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[a-z0-9._-]{1,180}$')
);

CREATE TABLE IF NOT EXISTS public.chat_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.chat_profiles(id) ON DELETE CASCADE,
  emoji varchar(32) NOT NULL CHECK (length(emoji) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_reactions_once UNIQUE (message_id, profile_id, emoji)
);

CREATE INDEX IF NOT EXISTS chat_members_profile_conversation_idx
  ON public.chat_members (profile_id, joined_at DESC);
CREATE INDEX IF NOT EXISTS chat_members_conversation_idx
  ON public.chat_members (conversation_id, profile_id);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_created_idx
  ON public.chat_messages (conversation_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS chat_messages_sender_created_idx
  ON public.chat_messages (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_messages_search_idx
  ON public.chat_messages USING gin (to_tsvector('simple', content));
CREATE INDEX IF NOT EXISTS chat_attachments_message_idx
  ON public.chat_attachments (message_id);
CREATE INDEX IF NOT EXISTS chat_attachments_conversation_idx
  ON public.chat_attachments (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_reactions_message_idx
  ON public.chat_reactions (message_id);

CREATE OR REPLACE FUNCTION chat_private.is_active_chat_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
    AND EXISTS (
      SELECT 1
      FROM public.chat_profiles AS profile
      WHERE profile.id = (SELECT auth.uid())
        AND profile.is_active = true
        AND profile.role IN ('owner', 'admin', 'sales', 'outreach', 'developer')
    );
$function$;

CREATE OR REPLACE FUNCTION chat_private.is_member(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT chat_private.is_active_chat_user()
    AND EXISTS (
      SELECT 1 FROM public.chat_members AS member
      WHERE member.conversation_id = p_conversation_id
        AND member.profile_id = (SELECT auth.uid())
    );
$function$;

CREATE OR REPLACE FUNCTION chat_private.is_group_admin(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT chat_private.is_active_chat_user()
    AND EXISTS (
      SELECT 1
      FROM public.chat_members AS member
      JOIN public.chat_conversations AS conversation ON conversation.id = member.conversation_id
      WHERE member.conversation_id = p_conversation_id
        AND member.profile_id = (SELECT auth.uid())
        AND member.member_role IN ('owner', 'admin')
        AND conversation.type = 'group'
    );
$function$;

CREATE OR REPLACE FUNCTION chat_private.can_remove_message(p_conversation_id uuid, p_sender_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT chat_private.is_active_chat_user()
    AND (
      p_sender_id = (SELECT auth.uid())
      OR chat_private.is_group_admin(p_conversation_id)
    );
$function$;

REVOKE ALL ON FUNCTION chat_private.is_active_chat_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION chat_private.is_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION chat_private.is_group_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION chat_private.can_remove_message(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION chat_private.is_active_chat_user() TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.is_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.is_group_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.can_remove_message(uuid, uuid) TO authenticated;

ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_conversations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reactions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.chat_conversations, public.chat_members, public.chat_messages,
  public.chat_attachments, public.chat_reactions FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.chat_conversations TO authenticated;
GRANT SELECT ON public.chat_members TO authenticated;
GRANT UPDATE (last_read_at, muted_until) ON public.chat_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.chat_messages TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_attachments TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_reactions TO authenticated;
GRANT ALL ON public.chat_conversations, public.chat_members, public.chat_messages,
  public.chat_attachments, public.chat_reactions TO service_role;

DROP POLICY IF EXISTS chat_conversations_member_select ON public.chat_conversations;
CREATE POLICY chat_conversations_member_select ON public.chat_conversations
  FOR SELECT TO authenticated
  USING (chat_private.is_member(id));
DROP POLICY IF EXISTS chat_conversations_group_admin_update ON public.chat_conversations;
CREATE POLICY chat_conversations_group_admin_update ON public.chat_conversations
  FOR UPDATE TO authenticated
  USING (chat_private.is_group_admin(id))
  WITH CHECK (chat_private.is_group_admin(id));

DROP POLICY IF EXISTS chat_members_visible_to_conversation_members ON public.chat_members;
CREATE POLICY chat_members_visible_to_conversation_members ON public.chat_members
  FOR SELECT TO authenticated
  USING (profile_id = (SELECT auth.uid()) OR chat_private.is_member(conversation_id));
DROP POLICY IF EXISTS chat_members_update_own_read_mute ON public.chat_members;
CREATE POLICY chat_members_update_own_read_mute ON public.chat_members
  FOR UPDATE TO authenticated
  USING (profile_id = (SELECT auth.uid()) AND chat_private.is_member(conversation_id))
  WITH CHECK (profile_id = (SELECT auth.uid()) AND chat_private.is_member(conversation_id));

DROP POLICY IF EXISTS chat_messages_member_select ON public.chat_messages;
CREATE POLICY chat_messages_member_select ON public.chat_messages
  FOR SELECT TO authenticated
  USING (chat_private.is_member(conversation_id));
DROP POLICY IF EXISTS chat_messages_member_insert ON public.chat_messages;
CREATE POLICY chat_messages_member_insert ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    chat_private.is_active_chat_user()
    AND sender_id = (SELECT auth.uid())
    AND chat_private.is_member(conversation_id)
    AND length(content) <= 5000
  );
DROP POLICY IF EXISTS chat_messages_sender_or_admin_update ON public.chat_messages;
CREATE POLICY chat_messages_sender_or_admin_update ON public.chat_messages
  FOR UPDATE TO authenticated
  USING (
    chat_private.is_member(conversation_id)
    AND (
      (sender_id = (SELECT auth.uid()) AND created_at >= now() - interval '15 minutes')
      OR chat_private.is_group_admin(conversation_id)
      OR sender_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    chat_private.is_member(conversation_id)
    AND (sender_id = (SELECT auth.uid()) OR chat_private.is_group_admin(conversation_id))
  );

CREATE OR REPLACE FUNCTION public.chat_messages_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
    OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.reply_to_message_id IS DISTINCT FROM OLD.reply_to_message_id THEN
    RAISE EXCEPTION 'Immutable message identity fields cannot be changed.' USING ERRCODE = '42501';
  END IF;

  IF NEW.content IS DISTINCT FROM OLD.content THEN
    IF OLD.sender_id <> (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Only the original sender can edit message text.' USING ERRCODE = '42501';
    END IF;
    IF OLD.created_at < now() - interval '15 minutes' THEN
      RAISE EXCEPTION 'The 15-minute message edit window has expired.' USING ERRCODE = '42501';
    END IF;
    NEW.edited_at := now();
  END IF;

  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND NEW.deleted_at IS NOT NULL THEN
    IF NOT chat_private.can_remove_message(OLD.conversation_id, OLD.sender_id) THEN
      RAISE EXCEPTION 'You cannot remove this message.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat_messages_guard_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS chat_messages_guard_update ON public.chat_messages;
CREATE TRIGGER chat_messages_guard_update
  BEFORE UPDATE ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.chat_messages_guard_update();

CREATE OR REPLACE FUNCTION public.chat_messages_touch_conversation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE public.chat_conversations
    SET last_message_at = NEW.created_at
    WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat_messages_touch_conversation() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS chat_messages_touch_conversation ON public.chat_messages;
CREATE TRIGGER chat_messages_touch_conversation
  AFTER INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.chat_messages_touch_conversation();

DROP POLICY IF EXISTS chat_attachments_member_select ON public.chat_attachments;
CREATE POLICY chat_attachments_member_select ON public.chat_attachments
  FOR SELECT TO authenticated
  USING (chat_private.is_member(conversation_id));
DROP POLICY IF EXISTS chat_attachments_member_insert ON public.chat_attachments;
CREATE POLICY chat_attachments_member_insert ON public.chat_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = (SELECT auth.uid())
    AND chat_private.is_member(conversation_id)
    AND EXISTS (
      SELECT 1 FROM public.chat_messages AS message
      WHERE message.id = chat_attachments.message_id
        AND message.conversation_id = chat_attachments.conversation_id
        AND message.sender_id = (SELECT auth.uid())
    )
  );
DROP POLICY IF EXISTS chat_attachments_uploader_or_admin_delete ON public.chat_attachments;
CREATE POLICY chat_attachments_uploader_or_admin_delete ON public.chat_attachments
  FOR DELETE TO authenticated
  USING (chat_private.is_member(conversation_id) AND (uploaded_by = (SELECT auth.uid()) OR chat_private.is_group_admin(conversation_id)));

DROP POLICY IF EXISTS chat_reactions_member_select ON public.chat_reactions;
CREATE POLICY chat_reactions_member_select ON public.chat_reactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.chat_messages AS message
      WHERE message.id = message_id AND chat_private.is_member(message.conversation_id)
    )
  );
DROP POLICY IF EXISTS chat_reactions_member_insert ON public.chat_reactions;
CREATE POLICY chat_reactions_member_insert ON public.chat_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.chat_messages AS message
      WHERE message.id = message_id AND chat_private.is_member(message.conversation_id)
    )
  );
DROP POLICY IF EXISTS chat_reactions_owner_delete ON public.chat_reactions;
CREATE POLICY chat_reactions_owner_delete ON public.chat_reactions
  FOR DELETE TO authenticated
  USING (profile_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.chat_get_or_create_direct(p_other_profile_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_key text;
  v_conversation uuid;
BEGIN
  IF NOT chat_private.is_active_chat_user() THEN
    RAISE EXCEPTION 'An active CRM employee session is required.' USING ERRCODE = '42501';
  END IF;
  IF p_other_profile_id IS NULL OR p_other_profile_id = v_me THEN
    RAISE EXCEPTION 'Choose another active employee.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.chat_profiles WHERE id = p_other_profile_id AND is_active = true) THEN
    RAISE EXCEPTION 'The selected employee is not active.' USING ERRCODE = '22023';
  END IF;

  v_key := CASE WHEN v_me::text < p_other_profile_id::text
    THEN v_me::text || ':' || p_other_profile_id::text
    ELSE p_other_profile_id::text || ':' || v_me::text END;

  INSERT INTO public.chat_conversations (type, name, created_by, direct_key)
  VALUES ('direct', NULL, v_me, v_key)
  ON CONFLICT (direct_key) DO NOTHING;

  SELECT id INTO v_conversation
  FROM public.chat_conversations WHERE direct_key = v_key;

  INSERT INTO public.chat_members (conversation_id, profile_id, member_role)
  VALUES (v_conversation, v_me, 'member'), (v_conversation, p_other_profile_id, 'member')
  ON CONFLICT (conversation_id, profile_id) DO NOTHING;
  RETURN v_conversation;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chat_create_group(p_name text, p_member_ids uuid[] DEFAULT '{}')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_conversation uuid;
  v_requested integer := (SELECT count(DISTINCT requested.member_id) FROM unnest(coalesce(p_member_ids, ARRAY[]::uuid[])) AS requested(member_id));
  v_found integer;
BEGIN
  IF NOT chat_private.is_active_chat_user() THEN
    RAISE EXCEPTION 'An active CRM employee session is required.' USING ERRCODE = '42501';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Group name must contain 1 to 80 characters.' USING ERRCODE = '22023';
  END IF;
  IF v_requested > 49 THEN RAISE EXCEPTION 'A group can contain at most 50 members.' USING ERRCODE = '22023'; END IF;

  SELECT count(DISTINCT profile.id) INTO v_found
  FROM public.chat_profiles AS profile
  WHERE profile.id = ANY(coalesce(p_member_ids, ARRAY[]::uuid[]))
    AND profile.id <> v_me
    AND profile.is_active = true;
  IF v_found <> v_requested THEN RAISE EXCEPTION 'One or more selected employees are not active.' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.chat_conversations (type, name, created_by)
  VALUES ('group', v_name, v_me) RETURNING id INTO v_conversation;
  INSERT INTO public.chat_members (conversation_id, profile_id, member_role)
  VALUES (v_conversation, v_me, 'owner');
  INSERT INTO public.chat_members (conversation_id, profile_id, member_role)
  SELECT v_conversation, profile_id, 'member'
  FROM public.chat_profiles
  WHERE id = ANY(coalesce(p_member_ids, ARRAY[]::uuid[])) AND id <> v_me AND is_active = true
  ON CONFLICT (conversation_id, profile_id) DO NOTHING;
  RETURN v_conversation;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chat_add_group_member(p_conversation_id uuid, p_profile_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT chat_private.is_group_admin(p_conversation_id) THEN
    RAISE EXCEPTION 'Only group owners and admins can add members.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.chat_profiles WHERE id = p_profile_id AND is_active = true) THEN
    RAISE EXCEPTION 'The selected employee is not active.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.chat_members (conversation_id, profile_id, member_role)
  SELECT p_conversation_id, p_profile_id, 'member'
  WHERE EXISTS (SELECT 1 FROM public.chat_conversations WHERE id = p_conversation_id AND type = 'group')
  ON CONFLICT (conversation_id, profile_id) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chat_remove_group_member(p_conversation_id uuid, p_profile_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_role text;
  v_target_role text;
BEGIN
  IF NOT chat_private.is_active_chat_user() THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.chat_conversations WHERE id = p_conversation_id AND type = 'group') THEN
    RAISE EXCEPTION 'This operation is available only in group conversations.' USING ERRCODE = '22023';
  END IF;
  SELECT member_role INTO v_actor_role FROM public.chat_members
    WHERE conversation_id = p_conversation_id AND profile_id = auth.uid();
  SELECT member_role INTO v_target_role FROM public.chat_members
    WHERE conversation_id = p_conversation_id AND profile_id = p_profile_id;
  IF v_target_role IS NULL THEN RETURN; END IF;
  IF p_profile_id = auth.uid() AND v_target_role <> 'owner' THEN
    DELETE FROM public.chat_members WHERE conversation_id = p_conversation_id AND profile_id = p_profile_id;
    RETURN;
  END IF;
  IF coalesce(v_actor_role, '') NOT IN ('owner', 'admin') THEN RAISE EXCEPTION 'Only group owners and admins can remove another member.' USING ERRCODE = '42501'; END IF;
  IF v_target_role = 'owner' THEN RAISE EXCEPTION 'The group owner cannot be removed.' USING ERRCODE = '42501'; END IF;
  IF v_actor_role = 'admin' AND v_target_role <> 'member' THEN RAISE EXCEPTION 'Admins cannot remove another group admin.' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.chat_members WHERE conversation_id = p_conversation_id AND profile_id = p_profile_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chat_rename_group(p_conversation_id uuid, p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_name text := btrim(coalesce(p_name, ''));
BEGIN
  IF NOT chat_private.is_group_admin(p_conversation_id) THEN RAISE EXCEPTION 'Only group owners and admins can rename this group.' USING ERRCODE = '42501'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Group name must contain 1 to 80 characters.' USING ERRCODE = '22023'; END IF;
  UPDATE public.chat_conversations SET name = v_name WHERE id = p_conversation_id AND type = 'group';
END;
$function$;

CREATE OR REPLACE FUNCTION public.chat_mark_read(p_conversation_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_read_at timestamptz := now();
BEGIN
  IF NOT chat_private.is_active_chat_user() THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.chat_members SET last_read_at = v_read_at
    WHERE conversation_id = p_conversation_id AND profile_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not a member of this conversation.' USING ERRCODE = '42501'; END IF;
  RETURN v_read_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_get_or_create_direct(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_create_group(text, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_add_group_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_remove_group_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_rename_group(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_mark_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_get_or_create_direct(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_create_group(text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_add_group_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_remove_group_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_rename_group(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_mark_read(uuid) TO authenticated;

-- Private bucket: max 10 MB per file, with an explicit allowlist of document/image formats.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'chat-attachments', 'chat-attachments', false, 10485760,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv', 'text/plain'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS chat_storage_member_read ON storage.objects;
CREATE POLICY chat_storage_member_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-attachments'
    AND chat_private.is_member((storage.foldername(name))[1]::uuid)
  );
DROP POLICY IF EXISTS chat_storage_message_upload ON storage.objects;
CREATE POLICY chat_storage_message_upload ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND chat_private.is_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1 FROM public.chat_messages AS message
      WHERE message.id = ((storage.foldername(name))[2])::uuid
        AND message.conversation_id = ((storage.foldername(name))[1])::uuid
        AND message.sender_id = (SELECT auth.uid())
    )
    AND (CASE
      WHEN coalesce(metadata ->> 'size', '') ~ '^[0-9]+$' THEN (metadata ->> 'size')::bigint
      ELSE 0
    END) <= CASE
      WHEN coalesce(metadata ->> 'mimetype', '') LIKE 'image/%' THEN 5242880
      ELSE 10485760
    END
  );
DROP POLICY IF EXISTS chat_storage_uploader_or_admin_delete ON storage.objects;
CREATE POLICY chat_storage_uploader_or_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-attachments'
    AND chat_private.is_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1 FROM public.chat_attachments AS attachment
      WHERE attachment.object_path = name
        AND attachment.conversation_id = ((storage.foldername(name))[1])::uuid
        AND (attachment.uploaded_by = (SELECT auth.uid()) OR chat_private.is_group_admin(attachment.conversation_id))
    )
  );

COMMENT ON TABLE public.chat_conversations IS 'Direct and group conversations for the ZARRAR CRM internal Team Chat.';
COMMENT ON TABLE public.chat_members IS 'Membership and per-employee read/mute state for Team Chat conversations.';
COMMENT ON TABLE public.chat_messages IS 'Team Chat message history. Messages are soft-deleted for moderation/history safety.';
COMMENT ON TABLE public.chat_attachments IS 'Metadata only; actual binary content is held in the private chat-attachments Storage bucket.';
COMMENT ON TABLE public.chat_reactions IS 'Lightweight employee emoji reactions to Team Chat messages.';

COMMIT;
