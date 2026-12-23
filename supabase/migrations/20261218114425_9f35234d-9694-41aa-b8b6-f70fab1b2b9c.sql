CREATE TABLE pos.user_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES pos.profiles(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, branch_id)
);
CREATE INDEX user_branches_branch_id_idx ON pos.user_branches (branch_id);
CREATE INDEX user_branches_company_id_idx ON pos.user_branches (company_id);

GRANT SELECT ON pos.user_branches TO authenticated;
GRANT ALL ON pos.user_branches TO service_role;

ALTER TABLE pos.user_branches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their own branch assignments"
  ON pos.user_branches FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

INSERT INTO pos.user_branches (user_id, branch_id, company_id)
SELECT uc.user_id, b.id, b.company_id
FROM pos.user_companies uc
JOIN pos.branches b ON b.company_id = uc.company_id
WHERE uc.role <> 'admin'
ON CONFLICT DO NOTHING;

DROP POLICY "Members can read branches of their companies" ON pos.branches;
CREATE POLICY "Admins read all branches, staff read assigned branches"
  ON pos.branches FOR SELECT TO authenticated
  USING (
    active AND (
      pos.has_staff_role((SELECT auth.uid()), company_id, 'admin'::public.staff_role)
      OR (
        pos.is_company_member((SELECT auth.uid()), company_id)
        AND EXISTS (
          SELECT 1 FROM pos.user_branches ub
          WHERE ub.branch_id = branches.id AND ub.user_id = (SELECT auth.uid())
        )
      )
    )
  );

-- One licence key per branch.
ALTER TABLE pos.license_keys
  ADD COLUMN branch_id uuid UNIQUE REFERENCES pos.branches(id) ON DELETE SET NULL;
ALTER TABLE pos.license_keys DROP CONSTRAINT license_keys_company_id_key;
CREATE INDEX license_keys_company_id_idx ON pos.license_keys (company_id);

UPDATE pos.license_keys lk
SET branch_id = (
  SELECT b.id FROM pos.branches b
  WHERE b.company_id = lk.company_id
  ORDER BY b.created_at, b.id LIMIT 1
)
WHERE lk.company_id IS NOT NULL AND lk.branch_id IS NULL;

CREATE OR REPLACE FUNCTION pos.register_company_with_license(p_user_id uuid, p_license_key text, p_company_name text, p_business_type text, p_company_phone text, p_address text, p_city text, p_country text, p_branch_name text, p_owner_name text, p_owner_email text, p_owner_phone text)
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

  UPDATE pos.license_keys lk
  SET company_id = v_company_id, branch_id = v_branch_id
  WHERE lk.id = v_license_id;

  RETURN QUERY SELECT v_company_id, v_branch_id;
END;
$function$;

CREATE OR REPLACE FUNCTION pos.create_branch_with_license(p_company_id uuid, p_license_key text, p_name text, p_code text, p_address text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_license_id uuid;
  v_branch_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.companies c WHERE c.id = p_company_id AND c.active) THEN
    RAISE EXCEPTION 'company_not_found';
  END IF;
  IF trim(coalesce(p_name, '')) = '' THEN
    RAISE EXCEPTION 'branch_name_required';
  END IF;

  SELECT lk.id INTO v_license_id
  FROM pos.license_keys lk
  WHERE lk.key = trim(p_license_key) AND lk.active AND lk.company_id IS NULL AND lk.branch_id IS NULL
  FOR UPDATE;

  IF v_license_id IS NULL THEN
    RAISE EXCEPTION 'invalid_or_used_license';
  END IF;

  INSERT INTO pos.branches (company_id, name, code, address)
  VALUES (p_company_id, trim(p_name), NULLIF(trim(p_code), ''), NULLIF(trim(p_address), ''))
  RETURNING id INTO v_branch_id;

  UPDATE pos.license_keys lk
  SET company_id = p_company_id, branch_id = v_branch_id
  WHERE lk.id = v_license_id;

  RETURN v_branch_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION pos.create_branch_with_license(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.create_branch_with_license(uuid, text, text, text, text) TO service_role;