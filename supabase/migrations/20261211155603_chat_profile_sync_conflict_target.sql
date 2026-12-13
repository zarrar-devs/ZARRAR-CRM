BEGIN;

CREATE OR REPLACE FUNCTION chat_private.sync_my_profile()
RETURNS TABLE (id uuid, appwrite_user_id text, display_name varchar, email text, role text, is_active boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  claims jsonb := auth.jwt();
  v_appwrite_user_id text;
  v_display_name text;
  v_email text;
  v_role text;
BEGIN
  IF claims ->> 'role' IS DISTINCT FROM 'authenticated'
     OR claims -> 'app_metadata' ->> 'identity_provider' IS DISTINCT FROM 'appwrite'
     OR claims -> 'app_metadata' ->> 'profile_sync' IS DISTINCT FROM 'true'
     OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Profile synchronization token is not authorized.' USING ERRCODE = '42501';
  END IF;
  v_appwrite_user_id := claims -> 'app_metadata' ->> 'appwrite_user_id';
  v_display_name := left(btrim(coalesce(claims -> 'app_metadata' ->> 'display_name', '')), 120);
  v_email := left(btrim(coalesce(claims ->> 'email', '')), 254);
  v_role := claims -> 'app_metadata' ->> 'app_role';
  IF coalesce(v_appwrite_user_id, '') = '' OR length(v_display_name) = 0
     OR v_role NOT IN ('owner','admin','sales','outreach','developer') THEN
    RAISE EXCEPTION 'Verified profile claims are incomplete or invalid.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  INSERT INTO public.chat_profiles AS current_profile
    (id, appwrite_user_id, display_name, email, role, is_active)
  VALUES (auth.uid(), v_appwrite_user_id, v_display_name, v_email, v_role, true)
  ON CONFLICT ON CONSTRAINT chat_profiles_appwrite_user_id_key DO UPDATE
    SET display_name = EXCLUDED.display_name, email = EXCLUDED.email,
        role = EXCLUDED.role, is_active = true, updated_at = now()
  RETURNING current_profile.id, current_profile.appwrite_user_id,
            current_profile.display_name, current_profile.email,
            current_profile.role, current_profile.is_active;
END;
$function$;

CREATE OR REPLACE FUNCTION chat_private.sync_employee_directory(p_employees jsonb)
RETURNS TABLE (id uuid, appwrite_user_id text, display_name varchar, role text, is_active boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  claims jsonb := auth.jwt();
  employee_count integer;
BEGIN
  IF claims ->> 'role' IS DISTINCT FROM 'authenticated'
     OR claims -> 'app_metadata' ->> 'identity_provider' IS DISTINCT FROM 'appwrite'
     OR claims -> 'app_metadata' ->> 'sync_scope' IS DISTINCT FROM 'chat_employee_directory'
     OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Employee directory sync token is not authorized.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_employees) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Employee directory payload must be an array.' USING ERRCODE = '22023';
  END IF;
  employee_count := jsonb_array_length(p_employees);
  IF employee_count > 5000 THEN
    RAISE EXCEPTION 'Employee directory payload exceeds the allowed size.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_employees) AS employee(
      appwrite_user_id text, display_name text, email text, role text, is_active boolean)
    WHERE coalesce(employee.appwrite_user_id, '') = ''
       OR length(btrim(coalesce(employee.display_name, ''))) = 0
       OR employee.role NOT IN ('owner','admin','sales','outreach','developer')
       OR employee.is_active IS NULL
  ) THEN
    RAISE EXCEPTION 'Employee directory contains an invalid record.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  INSERT INTO public.chat_profiles AS current_profile
    (appwrite_user_id, display_name, email, role, is_active)
  SELECT employee.appwrite_user_id, left(btrim(employee.display_name), 120),
         left(btrim(coalesce(employee.email, '')), 254), employee.role, employee.is_active
  FROM jsonb_to_recordset(p_employees) AS employee(
    appwrite_user_id text, display_name text, email text, role text, is_active boolean)
  ON CONFLICT ON CONSTRAINT chat_profiles_appwrite_user_id_key DO UPDATE
    SET display_name = EXCLUDED.display_name, email = EXCLUDED.email,
        role = EXCLUDED.role, is_active = EXCLUDED.is_active, updated_at = now()
  RETURNING current_profile.id, current_profile.appwrite_user_id,
            current_profile.display_name, current_profile.role, current_profile.is_active;
END;
$function$;

REVOKE ALL ON FUNCTION chat_private.sync_my_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION chat_private.sync_employee_directory(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION chat_private.sync_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION chat_private.sync_employee_directory(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_sync_my_profile()
RETURNS TABLE (id uuid, appwrite_user_id text, display_name varchar, email text, role text, is_active boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $function$ SELECT * FROM chat_private.sync_my_profile(); $function$;

CREATE OR REPLACE FUNCTION public.chat_sync_employee_directory(p_employees jsonb)
RETURNS TABLE (id uuid, appwrite_user_id text, display_name varchar, role text, is_active boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $function$ SELECT * FROM chat_private.sync_employee_directory(p_employees); $function$;

REVOKE ALL ON FUNCTION public.chat_sync_my_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_sync_employee_directory(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_sync_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_sync_employee_directory(jsonb) TO authenticated;
COMMIT;
