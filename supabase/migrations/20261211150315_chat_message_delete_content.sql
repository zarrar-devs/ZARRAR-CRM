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

  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND NEW.deleted_at IS NOT NULL THEN
    IF NOT chat_private.can_remove_message(OLD.conversation_id, OLD.sender_id) THEN
      RAISE EXCEPTION 'You cannot remove this message.' USING ERRCODE = '42501';
    END IF;
    NEW.content := '';
    RETURN NEW;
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
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat_messages_guard_update() FROM PUBLIC, anon, authenticated;
