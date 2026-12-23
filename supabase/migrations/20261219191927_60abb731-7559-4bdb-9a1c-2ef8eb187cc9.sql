CREATE TABLE pos.devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  license_key_id uuid NOT NULL REFERENCES pos.license_keys(id) ON DELETE CASCADE,
  device_hash text NOT NULL,
  name text NOT NULL,
  platform text NOT NULL DEFAULT 'android',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'removed')),
  requested_by uuid,
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_at timestamptz,
  removed_by uuid,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX devices_one_per_key_idx ON pos.devices (license_key_id) WHERE status IN ('pending', 'approved');
CREATE INDEX devices_branch_hash_idx ON pos.devices (branch_id, device_hash);
CREATE INDEX devices_company_id_idx ON pos.devices (company_id);

GRANT ALL ON pos.devices TO service_role;
ALTER TABLE pos.devices ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_devices_updated_at
  BEFORE UPDATE ON pos.devices
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Registers a device under the branch's own licence key. Returns the device's status.
CREATE OR REPLACE FUNCTION pos.register_device(
  p_user_id uuid,
  p_company_id uuid,
  p_branch_id uuid,
  p_license_key text,
  p_device_hash text,
  p_name text,
  p_platform text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_license_id uuid;
  v_current pos.devices%ROWTYPE;
BEGIN
  SELECT lk.id INTO v_license_id
  FROM pos.license_keys lk
  JOIN pos.branches b ON b.id = lk.branch_id
  WHERE lk.key = trim(p_license_key)
    AND lk.active
    AND lk.branch_id = p_branch_id
    AND b.company_id = p_company_id
  FOR UPDATE OF lk;

  IF v_license_id IS NULL THEN
    RAISE EXCEPTION 'invalid_license';
  END IF;

  SELECT d.* INTO v_current
  FROM pos.devices d
  WHERE d.license_key_id = v_license_id AND d.status IN ('pending', 'approved');

  IF FOUND THEN
    IF v_current.device_hash = p_device_hash THEN
      RETURN v_current.status;
    END IF;
    RAISE EXCEPTION 'device_limit';
  END IF;

  INSERT INTO pos.devices (company_id, branch_id, license_key_id, device_hash, name, platform, requested_by)
  VALUES (p_company_id, p_branch_id, v_license_id, p_device_hash, trim(p_name), p_platform, p_user_id);

  RETURN 'pending';
END;
$function$;

REVOKE EXECUTE ON FUNCTION pos.register_device(uuid, uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.register_device(uuid, uuid, uuid, text, text, text, text) TO service_role;