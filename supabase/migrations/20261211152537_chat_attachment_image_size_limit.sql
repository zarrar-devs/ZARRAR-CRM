ALTER TABLE public.chat_attachments
  DROP CONSTRAINT IF EXISTS chat_attachments_image_size_check;
ALTER TABLE public.chat_attachments
  ADD CONSTRAINT chat_attachments_image_size_check
  CHECK (
    (mime_type LIKE 'image/%' AND size_bytes <= 5242880)
    OR (mime_type NOT LIKE 'image/%' AND size_bytes <= 10485760)
  );
