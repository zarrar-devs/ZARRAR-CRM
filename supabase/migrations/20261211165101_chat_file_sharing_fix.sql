BEGIN;

-- Supabase Free supports a maximum 50 MiB upload per file. Allow arbitrary
-- content types and let the bucket enforce the byte cap. Keep this bucket private.
UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = NULL
WHERE id = 'chat-attachments';

ALTER TABLE public.chat_attachments
  DROP CONSTRAINT IF EXISTS chat_attachments_allowed_mime,
  DROP CONSTRAINT IF EXISTS chat_attachments_mime_type_check,
  DROP CONSTRAINT IF EXISTS chat_attachments_image_size_check,
  DROP CONSTRAINT IF EXISTS chat_attachments_size_bytes_check;

ALTER TABLE public.chat_attachments
  ADD CONSTRAINT chat_attachments_mime_type_check
    CHECK (length(btrim(mime_type)) BETWEEN 1 AND 120 AND mime_type !~ '[[:space:]]'),
  ADD CONSTRAINT chat_attachments_size_bytes_check
    CHECK (size_bytes > 0 AND size_bytes <= 52428800);

-- Storage's object metadata can be incomplete during policy evaluation for a
-- streaming/TUS upload. The bucket itself enforces 50 MiB. RLS must authorize
-- the actual sender and conversation membership, not metadata supplied late.
DROP POLICY IF EXISTS chat_storage_message_upload ON storage.objects;
CREATE POLICY chat_storage_message_upload
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND coalesce(array_length(storage.foldername(name), 1), 0) = 2
    AND chat_private.is_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1
      FROM public.chat_messages AS message
      WHERE message.id = ((storage.foldername(name))[2])::uuid
        AND message.conversation_id = ((storage.foldername(name))[1])::uuid
        AND message.sender_id = (SELECT auth.uid())
        AND message.deleted_at IS NULL
    )
  );

COMMENT ON COLUMN public.chat_attachments.size_bytes IS
  'Exact original upload size in bytes; attachments are stored without image compression or file transcoding.';

COMMIT;
