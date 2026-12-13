BEGIN;
DROP POLICY IF EXISTS chat_storage_message_upload ON storage.objects;
CREATE POLICY chat_storage_message_upload
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND chat_private.is_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1
      FROM public.chat_messages AS message
      WHERE message.id = ((storage.foldername(name))[2])::uuid
        AND message.conversation_id = ((storage.foldername(name))[1])::uuid
        AND message.sender_id = (SELECT auth.uid())
        AND message.deleted_at IS NULL
    )
    AND (CASE
      WHEN coalesce(metadata ->> 'size', '') ~ '^[0-9]+$'
        THEN (metadata ->> 'size')::bigint
      ELSE 999999999
    END) <= CASE
      WHEN coalesce(metadata ->> 'mimetype', '') LIKE 'image/%' THEN 5242880
      ELSE 10485760
    END
  );
COMMIT;
