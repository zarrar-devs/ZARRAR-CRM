BEGIN;

CREATE TABLE IF NOT EXISTS public.chat_notification_preferences (
  profile_id uuid PRIMARY KEY
    REFERENCES public.chat_profiles(id) ON DELETE CASCADE,
  desktop_enabled boolean NOT NULL DEFAULT false,
  sound_enabled boolean NOT NULL DEFAULT false,
  show_preview boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_notification_preferences FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.chat_notification_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_notification_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_notification_preferences TO service_role;

DROP POLICY IF EXISTS chat_notification_preferences_select_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_select_self
  ON public.chat_notification_preferences
  FOR SELECT TO authenticated
  USING (
    profile_id = (SELECT auth.uid())
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
  );

DROP POLICY IF EXISTS chat_notification_preferences_insert_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_insert_self
  ON public.chat_notification_preferences
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = (SELECT auth.uid())
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
  );

DROP POLICY IF EXISTS chat_notification_preferences_update_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_update_self
  ON public.chat_notification_preferences
  FOR UPDATE TO authenticated
  USING (
    profile_id = (SELECT auth.uid())
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
  )
  WITH CHECK (
    profile_id = (SELECT auth.uid())
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
  );

DROP POLICY IF EXISTS chat_notification_preferences_delete_self ON public.chat_notification_preferences;
CREATE POLICY chat_notification_preferences_delete_self
  ON public.chat_notification_preferences
  FOR DELETE TO authenticated
  USING (
    profile_id = (SELECT auth.uid())
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
  );

CREATE OR REPLACE FUNCTION public.chat_notification_preferences_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.chat_notification_preferences_touch_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS chat_notification_preferences_touch_updated_at ON public.chat_notification_preferences;
CREATE TRIGGER chat_notification_preferences_touch_updated_at
  BEFORE UPDATE ON public.chat_notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.chat_notification_preferences_touch_updated_at();

COMMENT ON TABLE public.chat_notification_preferences IS
  'Employee-controlled Team Chat notification preferences. Each employee can read and change only their own row.';

COMMIT;
