BEGIN;

CREATE TABLE IF NOT EXISTS public.chat_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appwrite_user_id text NOT NULL,
  display_name varchar(120) NOT NULL,
  email text NOT NULL,
  role text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_profiles_appwrite_user_id_key UNIQUE (appwrite_user_id),
  CONSTRAINT chat_profiles_role_check
    CHECK (role IN ('owner', 'admin', 'sales', 'outreach', 'developer')),
  CONSTRAINT chat_profiles_display_name_check
    CHECK (length(btrim(display_name)) BETWEEN 1 AND 120),
  CONSTRAINT chat_profiles_email_check
    CHECK (length(email) <= 254)
);

CREATE INDEX IF NOT EXISTS chat_profiles_active_name_idx
  ON public.chat_profiles (display_name)
  WHERE is_active = true;

ALTER TABLE public.chat_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_profiles FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.chat_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.chat_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_profiles TO service_role;

DROP POLICY IF EXISTS chat_profiles_select_active ON public.chat_profiles;
CREATE POLICY chat_profiles_select_active
  ON public.chat_profiles
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS chat_profiles_require_appwrite_bridge ON public.chat_profiles;
CREATE POLICY chat_profiles_require_appwrite_bridge
  ON public.chat_profiles
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.jwt() -> 'app_metadata' ->> 'identity_provider') = 'appwrite'
  );

CREATE OR REPLACE FUNCTION public.chat_profiles_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.chat_profiles_touch_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS chat_profiles_touch_updated_at ON public.chat_profiles;
CREATE TRIGGER chat_profiles_touch_updated_at
  BEFORE UPDATE ON public.chat_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.chat_profiles_touch_updated_at();

COMMENT ON TABLE public.chat_profiles IS
  'Verified Appwrite employee identity mapping for Supabase third-party JWT auth. Managed only by the server-side token bridge.';

COMMIT;
