CREATE TABLE pos.system_branding (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  name text NOT NULL DEFAULT 'BeanzPOS' CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  theme text NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  primary_color text CHECK (primary_color IS NULL OR primary_color ~ '^#[0-9a-f]{6}$'),
  logo_data text CHECK (logo_data IS NULL OR char_length(logo_data) <= 300000),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON pos.system_branding TO service_role;
ALTER TABLE pos.system_branding ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Reject browser access to system branding" ON pos.system_branding
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE TRIGGER update_system_branding_updated_at BEFORE UPDATE ON pos.system_branding
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
INSERT INTO pos.system_branding (id) VALUES (true);

CREATE TABLE pos.system_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  action text NOT NULL,
  company_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX system_audit_created_at_idx ON pos.system_audit (created_at DESC);
GRANT ALL ON pos.system_audit TO service_role;
ALTER TABLE pos.system_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Reject browser access to system audit" ON pos.system_audit
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT ON pos.user_roles TO authenticated;

CREATE OR REPLACE FUNCTION pos.system_company_overview()
RETURNS TABLE (id uuid, name text, code text, branches bigint, items bigint, sales bigint)
LANGUAGE sql STABLE SET search_path TO 'pos', 'public' AS $$
  SELECT c.id, c.name, c.code,
    (SELECT count(*) FROM pos.branches b WHERE b.company_id = c.id),
    (SELECT count(*) FROM pos.products p WHERE p.company_id = c.id),
    (SELECT count(*) FROM pos.retails r WHERE r.company_id = c.id)
  FROM pos.companies c ORDER BY c.name, c.created_at;
$$;

CREATE OR REPLACE FUNCTION pos.system_delete_master_data(p_company_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pos', 'public' AS $$
DECLARE
  v jsonb := '{}'::jsonb;
  n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.companies c WHERE c.id = p_company_id) THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  DELETE FROM pos.held_orders WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('held_orders', n);
  DELETE FROM pos.stock_transactions WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('stock_transactions', n);
  DELETE FROM pos.promotions WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('offers', n);
  DELETE FROM pos.discount_options WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('discounts', n);
  DELETE FROM pos.products WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('items', n);
  DELETE FROM pos.product_groups WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('groups', n);
  DELETE FROM pos.dining_tables WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('tables', n);
  DELETE FROM pos.customers WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('customers', n);
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION pos.system_reset_invoice_numbers(p_company_id uuid, p_delete_sales boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pos', 'public' AS $$
DECLARE
  n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.companies c WHERE c.id = p_company_id) THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  -- Holds back a checkout of this company until the reset has finished.
  PERFORM 1 FROM pos.branch_counters bc WHERE bc.company_id = p_company_id FOR UPDATE;
  SELECT count(*) INTO n FROM pos.retails r WHERE r.company_id = p_company_id;
  IF n > 0 AND NOT coalesce(p_delete_sales, false) THEN
    RAISE EXCEPTION 'sales_exist';
  END IF;
  IF n > 0 THEN
    DELETE FROM pos.customer_loyalty_points WHERE company_id = p_company_id AND retail_id IS NOT NULL;
    DELETE FROM pos.retails WHERE company_id = p_company_id;
  END IF;
  UPDATE pos.branch_counters SET last_invoice = 0, last_return = 0 WHERE company_id = p_company_id;
  RETURN jsonb_build_object('sales', n);
END;
$$;

REVOKE EXECUTE ON FUNCTION pos.system_company_overview() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION pos.system_delete_master_data(uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION pos.system_reset_invoice_numbers(uuid, boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.system_company_overview() TO service_role;
GRANT EXECUTE ON FUNCTION pos.system_delete_master_data(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION pos.system_reset_invoice_numbers(uuid, boolean) TO service_role;