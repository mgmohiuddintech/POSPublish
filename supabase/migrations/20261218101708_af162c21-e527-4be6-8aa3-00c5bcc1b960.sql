CREATE TYPE public.staff_role AS ENUM ('admin', 'manager', 'cashier');

CREATE OR REPLACE FUNCTION public.is_company_member(_user_id uuid, _company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT false;
$$;

CREATE OR REPLACE FUNCTION public.has_company_role(_user_id uuid, _company_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT false;
$$;

CREATE OR REPLACE FUNCTION public.has_staff_role(_user_id uuid, _company_id uuid, _role public.staff_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT false;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN new;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_company_member(uuid, uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.has_company_role(uuid, uuid, public.app_role) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.has_staff_role(uuid, uuid, public.staff_role) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.has_global_role(uuid, public.app_global_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_company_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_company_role(uuid, uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_staff_role(uuid, uuid, public.staff_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_global_role(uuid, public.app_global_role) TO authenticated, service_role;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  email text,
  full_name text,
  avatar_url text,
  phone text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX profiles_username_lower_idx ON public.profiles (lower(username));
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, avatar_url, phone, updated_at) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own profile" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "Users can update their own basic profile" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, email, full_name, avatar_url)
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

INSERT INTO public.profiles (id, username, email, full_name, avatar_url)
SELECT
  u.id,
  'user_' || replace(u.id::text, '-', ''),
  u.email,
  COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
  u.raw_user_meta_data->>'avatar_url'
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text UNIQUE,
  business_type text,
  phone text,
  address text,
  city text,
  country text,
  logo_url text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX companies_active_idx ON public.companies (active);
GRANT SELECT ON public.companies TO authenticated;
GRANT ALL ON public.companies TO service_role;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read their active companies" ON public.companies
  FOR SELECT TO authenticated USING (active AND public.is_company_member(auth.uid(), id));
CREATE TRIGGER update_companies_updated_at BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text,
  address text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE INDEX branches_company_id_idx ON public.branches (company_id);
CREATE INDEX branches_company_active_idx ON public.branches (company_id, active);
GRANT SELECT ON public.branches TO authenticated;
GRANT ALL ON public.branches TO service_role;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read branches of their companies" ON public.branches
  FOR SELECT TO authenticated USING (active AND public.is_company_member(auth.uid(), company_id));
CREATE TRIGGER update_branches_updated_at BEFORE UPDATE ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.user_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  role public.staff_role NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, company_id)
);
CREATE INDEX user_companies_company_id_idx ON public.user_companies (company_id);
CREATE INDEX user_companies_company_role_idx ON public.user_companies (company_id, role, active);
GRANT SELECT ON public.user_companies TO authenticated;
GRANT ALL ON public.user_companies TO service_role;
ALTER TABLE public.user_companies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own company memberships" ON public.user_companies
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER update_user_companies_updated_at BEFORE UPDATE ON public.user_companies
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.is_company_member(_user_id uuid, _company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_companies uc
    JOIN public.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.active
      AND p.active
  );
$$;

CREATE OR REPLACE FUNCTION public.has_company_role(_user_id uuid, _company_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_companies uc
    JOIN public.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.role::text = _role::text
      AND uc.active
      AND p.active
  );
$$;

CREATE OR REPLACE FUNCTION public.has_staff_role(_user_id uuid, _company_id uuid, _role public.staff_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_companies uc
    JOIN public.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.role = _role
      AND uc.active
      AND p.active
  );
$$;

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_global_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
CREATE INDEX user_roles_role_idx ON public.user_roles (role);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own global roles" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER update_user_roles_updated_at BEFORE UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.license_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  plan text NOT NULL DEFAULT 'Standard',
  active boolean NOT NULL DEFAULT true,
  company_id uuid UNIQUE REFERENCES public.companies(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX license_keys_available_idx ON public.license_keys (active, company_id) WHERE company_id IS NULL;
GRANT ALL ON public.license_keys TO service_role;
ALTER TABLE public.license_keys ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER update_license_keys_updated_at BEFORE UPDATE ON public.license_keys
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.staff_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_cards_user_id_idx ON public.staff_cards (user_id);
GRANT ALL ON public.staff_cards TO service_role;
ALTER TABLE public.staff_cards ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER update_staff_cards_updated_at BEFORE UPDATE ON public.staff_cards
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.register_company_with_license(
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
SET search_path = public
AS $$
DECLARE
  v_license_id uuid;
  v_company_id uuid;
  v_branch_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND active) THEN
    RAISE EXCEPTION 'active_profile_required';
  END IF;

  SELECT id INTO v_license_id
  FROM public.license_keys
  WHERE key = trim(p_license_key) AND active AND company_id IS NULL
  FOR UPDATE;

  IF v_license_id IS NULL THEN
    RAISE EXCEPTION 'invalid_or_used_license';
  END IF;

  INSERT INTO public.companies (name, business_type, phone, address, city, country)
  VALUES (
    trim(p_company_name),
    trim(p_business_type),
    NULLIF(trim(p_company_phone), ''),
    NULLIF(trim(p_address), ''),
    NULLIF(trim(p_city), ''),
    NULLIF(trim(p_country), '')
  )
  RETURNING id INTO v_company_id;

  INSERT INTO public.branches (company_id, name, address)
  VALUES (v_company_id, trim(p_branch_name), NULLIF(trim(p_address), ''))
  RETURNING id INTO v_branch_id;

  UPDATE public.profiles
  SET full_name = trim(p_owner_name),
      email = NULLIF(trim(p_owner_email), ''),
      phone = NULLIF(trim(p_owner_phone), '')
  WHERE id = p_user_id;

  INSERT INTO public.user_companies (user_id, company_id, role)
  VALUES (p_user_id, v_company_id, 'admin');

  UPDATE public.license_keys SET company_id = v_company_id WHERE id = v_license_id;

  RETURN QUERY SELECT v_company_id, v_branch_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text) TO service_role;

INSERT INTO public.companies (id, name, code, business_type, logo_url) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Lasani Cafe', 'LSN', 'Coffee shop / Café', '/__l5e/assets-v1/859e4b51-0451-42a8-975e-5e0ea764b6d9/lasani-cafe-logo.png'),
  ('10000000-0000-4000-8000-000000000002', 'Peacock Restaurant', 'PCK', 'Restaurant', '/__l5e/assets-v1/19a6d415-43f9-4e03-be98-599304b8034e/peacock-restaurant-logo.png');

INSERT INTO public.branches (id, company_id, name, code) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Malaz Branch', 'LSN-01'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Murabba Branch', 'LSN-02'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'Rawdah Branch', 'LSN-03'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'Farazdaq Branch', 'LSN-04'),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 'Farazdaq Branch', 'PCK-01');