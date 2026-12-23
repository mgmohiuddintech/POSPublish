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
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id AND p.active) THEN
    RAISE EXCEPTION 'active_profile_required';
  END IF;

  SELECT lk.id INTO v_license_id
  FROM public.license_keys lk
  WHERE lk.key = trim(p_license_key) AND lk.active AND lk.company_id IS NULL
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

  UPDATE public.profiles p
  SET full_name = trim(p_owner_name),
      email = NULLIF(trim(p_owner_email), ''),
      phone = NULLIF(trim(p_owner_phone), '')
  WHERE p.id = p_user_id;

  INSERT INTO public.user_companies (user_id, company_id, role)
  VALUES (p_user_id, v_company_id, 'admin');

  UPDATE public.license_keys lk SET company_id = v_company_id WHERE lk.id = v_license_id;

  RETURN QUERY SELECT v_company_id, v_branch_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_company_with_license(uuid, text, text, text, text, text, text, text, text, text, text, text) TO service_role;