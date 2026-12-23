CREATE SCHEMA pos;
GRANT USAGE ON SCHEMA pos TO anon, authenticated, service_role;

ALTER TABLE public.profiles SET SCHEMA pos;
ALTER TABLE public.companies SET SCHEMA pos;
ALTER TABLE public.branches SET SCHEMA pos;
ALTER TABLE public.user_companies SET SCHEMA pos;
ALTER TABLE public.user_roles SET SCHEMA pos;
ALTER TABLE public.license_keys SET SCHEMA pos;
ALTER TABLE public.staff_cards SET SCHEMA pos;

CREATE OR REPLACE FUNCTION pos.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pos, public
AS $$
BEGIN
  INSERT INTO pos.profiles (id, username, email, full_name, avatar_url)
  VALUES (
    new.id,
    COALESCE(
      NULLIF(lower(trim(new.raw_user_meta_data->>'username')), ''),
      'user_' || replace(new.id::text, '-', '')
    ),
    new.email,
    COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;
REVOKE EXECUTE ON FUNCTION pos.handle_new_user() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.handle_new_user() TO service_role;

DROP TRIGGER on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION pos.handle_new_user();

CREATE OR REPLACE FUNCTION pos.is_company_member(_user_id uuid, _company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pos, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM pos.user_companies uc
    JOIN pos.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.active
      AND p.active
  );
$$;

CREATE OR REPLACE FUNCTION pos.has_company_role(_user_id uuid, _company_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pos, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM pos.user_companies uc
    JOIN pos.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.role::text = _role::text
      AND uc.active
      AND p.active
  );
$$;

CREATE OR REPLACE FUNCTION pos.has_staff_role(_user_id uuid, _company_id uuid, _role public.staff_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pos, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM pos.user_companies uc
    JOIN pos.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.role = _role
      AND uc.active
      AND p.active
  );
$$;

CREATE OR REPLACE FUNCTION pos.has_global_role(_user_id uuid, _role public.app_global_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pos, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM pos.user_roles ur
    WHERE ur.user_id = _user_id AND ur.role = _role
  );
$$;

REVOKE EXECUTE ON FUNCTION pos.is_company_member(uuid, uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION pos.has_company_role(uuid, uuid, public.app_role) FROM public, anon;
REVOKE EXECUTE ON FUNCTION pos.has_staff_role(uuid, uuid, public.staff_role) FROM public, anon;
REVOKE EXECUTE ON FUNCTION pos.has_global_role(uuid, public.app_global_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION pos.is_company_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pos.has_company_role(uuid, uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pos.has_staff_role(uuid, uuid, public.staff_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pos.has_global_role(uuid, public.app_global_role) TO authenticated, service_role;

DROP POLICY "Members can read their active companies" ON pos.companies;
CREATE POLICY "Members can read their active companies" ON pos.companies
  FOR SELECT TO authenticated USING (active AND pos.is_company_member((select auth.uid()), id));
DROP POLICY "Members can read branches of their companies" ON pos.branches;
CREATE POLICY "Members can read branches of their companies" ON pos.branches
  FOR SELECT TO authenticated USING (active AND pos.is_company_member((select auth.uid()), company_id));

CREATE OR REPLACE FUNCTION pos.register_company_with_license(
  p_user_id uuid,
  p_license_key text,
  p_company_name text,
  p_business_type text,
  p_company_phone text,
  p_address text,
  p_city text,
  p_country text,
  p_branch_name text,
  p_owner_name text,
  p_owner_email text,
  p_owner_phone text
)
RETURNS TABLE (company_id uuid, branch_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pos, public
AS $$
DECLARE
  v_license_id uuid;
  v_company_id uuid;
  v_branch_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.profiles p WHERE p.id = p_user_id AND p.active) THEN
    RAISE EXCEPTION 'active_profile_required';
  END IF;

  SELECT lk.id INTO v_license_id
  FROM pos.license_keys lk
  WHERE lk.key = trim(p_license_key) AND lk.active AND lk.company_id IS NULL
  FOR UPDATE;

  IF v_license_id IS NULL THEN
    RAISE EXCEPTION 'invalid_or_used_license';
  END IF;

  INSERT INTO pos.companies (name, business_type, phone, address, city, country)
  VALUES (
    trim(p_company_name),
    trim(p_business_type),
    NULLIF(trim(p_company_phone), ''),
    NULLIF(trim(p_address), ''),
    NULLIF(trim(p_city), ''),
    NULLIF(trim(p_country), '')
  )
  RETURNING id INTO v_company_id;

  INSERT INTO pos.branches (company_id, name, address)
  VALUES (v_company_id, trim(p_branch_name), NULLIF(trim(p_address), ''))
  RETURNING id INTO v_branch_id;

  UPDATE pos.profiles p
  SET full_name = trim(p_owner_name),
      email = NULLIF(trim(p_owner_email), ''),
      phone = NULLIF(trim(p_owner_phone), '')
  WHERE p.id = p_user_id;

  INSERT INTO pos.user_companies (user_id, company_id, role)
  VALUES (p_user_id, v_company_id, 'admin');

  UPDATE pos.license_keys lk SET company_id = v_company_id WHERE lk.id = v_license_id;

  RETURN QUERY SELECT v_company_id, v_branch_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION pos.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text) TO service_role;

DROP FUNCTION public.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text);
DROP FUNCTION public.has_staff_role(uuid, uuid, public.staff_role);
DROP FUNCTION public.has_company_role(uuid, uuid, public.app_role);
CREATE OR REPLACE FUNCTION public.has_global_role(_user_id uuid, _role public.app_global_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pos, public
AS $$
  SELECT pos.has_global_role(_user_id, _role);
$$;
REVOKE EXECUTE ON FUNCTION public.has_global_role(uuid, public.app_global_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_global_role(uuid, public.app_global_role) TO authenticated, service_role;
DROP FUNCTION public.is_company_member(uuid, uuid);
DROP FUNCTION public.handle_new_user();

ALTER ROLE authenticator SET pgrst.db_schemas = 'public, pos';
NOTIFY pgrst, 'reload config';