CREATE OR REPLACE FUNCTION pos.add_company_with_license(
  p_user_id uuid,
  p_license_key text,
  p_company_name text,
  p_business_type text,
  p_company_phone text,
  p_address text,
  p_city text,
  p_country text,
  p_branch_name text
)
RETURNS TABLE(company_id uuid, branch_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_license_id uuid;
  v_company_id uuid;
  v_branch_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.profiles p WHERE p.id = p_user_id AND p.active) THEN
    RAISE EXCEPTION 'active_profile_required';
  END IF;
  IF trim(coalesce(p_company_name, '')) = '' OR trim(coalesce(p_business_type, '')) = ''
     OR trim(coalesce(p_branch_name, '')) = '' THEN
    RAISE EXCEPTION 'company_details_required';
  END IF;

  SELECT lk.id INTO v_license_id
  FROM pos.license_keys lk
  WHERE lk.key = trim(p_license_key) AND lk.active AND lk.company_id IS NULL AND lk.branch_id IS NULL
  FOR UPDATE;

  IF v_license_id IS NULL THEN
    RAISE EXCEPTION 'invalid_or_used_license';
  END IF;

  INSERT INTO pos.companies (name, business_type, phone, address, city, country)
  VALUES (
    trim(p_company_name),
    trim(p_business_type),
    NULLIF(trim(coalesce(p_company_phone, '')), ''),
    NULLIF(trim(coalesce(p_address, '')), ''),
    NULLIF(trim(coalesce(p_city, '')), ''),
    NULLIF(trim(coalesce(p_country, '')), '')
  )
  RETURNING id INTO v_company_id;

  INSERT INTO pos.branches (company_id, name, address)
  VALUES (v_company_id, trim(p_branch_name), NULLIF(trim(coalesce(p_address, '')), ''))
  RETURNING id INTO v_branch_id;

  INSERT INTO pos.user_companies (user_id, company_id, role)
  VALUES (p_user_id, v_company_id, 'admin');

  UPDATE pos.license_keys lk
  SET company_id = v_company_id, branch_id = v_branch_id
  WHERE lk.id = v_license_id;

  RETURN QUERY SELECT v_company_id, v_branch_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION pos.add_company_with_license(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.add_company_with_license(uuid, text, text, text, text, text, text, text, text) TO service_role;