CREATE TABLE pos.raw_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  unit text NOT NULL DEFAULT 'Piece',
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX raw_materials_company_name_idx ON pos.raw_materials (company_id, lower(name));
GRANT ALL ON pos.raw_materials TO service_role;
ALTER TABLE pos.raw_materials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No direct access to raw materials" ON pos.raw_materials FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

ALTER TABLE pos.purchase_items ADD COLUMN material_id uuid REFERENCES pos.raw_materials(id) ON DELETE SET NULL;
CREATE INDEX purchase_items_material_idx ON pos.purchase_items (material_id);
ALTER TABLE pos.purchase_items ALTER COLUMN unit_cost TYPE numeric(16,4);

-- Saves one purchase of raw materials: each line is a material with its unit, quantity and total amount;
-- the unit price is the amount over the quantity. Cash comes out of the chosen open shifts. No stock changes.
CREATE FUNCTION pos.record_material_purchase(p_user_id uuid, p_company_id uuid, p_branch_id uuid, p_purchase jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_request uuid := nullif(p_purchase->>'client_request_id', '')::uuid;
  v_existing pos.purchases;
  v_purchase pos.purchases;
  v_total numeric := round(coalesce((p_purchase->>'total')::numeric, -1), 2);
  v_item jsonb;
  v_pay jsonb;
  v_material pos.raw_materials;
  v_qty numeric;
  v_line_total numeric;
  v_unit text;
  v_line integer := 0;
  v_lines_total numeric := 0;
  v_paid numeric := 0;
  v_amount numeric;
  v_shift pos.shifts;
  v_number bigint;
  v_name text;
BEGIN
  IF v_request IS NOT NULL THEN
    SELECT * INTO v_existing FROM pos.purchases p WHERE p.branch_id = p_branch_id AND p.client_request_id = v_request;
    IF v_existing.id IS NOT NULL THEN
      RETURN jsonb_build_object('id', v_existing.id, 'purchase_number', v_existing.purchase_number, 'duplicate', true);
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = p_branch_id AND b.company_id = p_company_id AND b.active) THEN
    RAISE EXCEPTION 'branch_not_found';
  END IF;
  IF trim(coalesce(p_purchase->>'supplier_name', '')) = '' THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
  IF jsonb_array_length(coalesce(p_purchase->'items', '[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
  IF v_total < 0 THEN RAISE EXCEPTION 'purchase_invalid'; END IF;

  SELECT coalesce(nullif(trim(pr.full_name), ''), pr.username) INTO v_name FROM pos.profiles pr WHERE pr.id = p_user_id;

  INSERT INTO pos.branch_counters (branch_id, company_id, last_invoice, last_purchase)
  VALUES (p_branch_id, p_company_id, 0, 1)
  ON CONFLICT (branch_id) DO UPDATE SET last_purchase = pos.branch_counters.last_purchase + 1
  RETURNING last_purchase INTO v_number;

  INSERT INTO pos.purchases (
    company_id, branch_id, purchase_number, supplier_name, purchase_date,
    currency, subtotal, discount_total, invoice_discount, tax_percent, prices_include_tax, tax_total, total, paid_total,
    created_by, created_by_name, client_request_id
  ) VALUES (
    p_company_id, p_branch_id, 'PUR-' || lpad(v_number::text, 6, '0'), trim(p_purchase->>'supplier_name'),
    (p_purchase->>'purchase_date')::date,
    coalesce(nullif(p_purchase->>'currency', ''), 'SAR'),
    round((p_purchase->>'subtotal')::numeric, 2), round(coalesce((p_purchase->>'discount')::numeric, 0), 2),
    round(coalesce((p_purchase->>'discount')::numeric, 0), 2), coalesce((p_purchase->>'tax_percent')::numeric, 0),
    coalesce((p_purchase->>'prices_include_tax')::boolean, false), round(coalesce((p_purchase->>'tax_total')::numeric, 0), 2),
    v_total, 0, p_user_id, coalesce(v_name, 'User'), v_request
  ) RETURNING * INTO v_purchase;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_purchase->'items') LOOP
    v_line := v_line + 1;
    v_qty := (v_item->>'quantity')::numeric;
    v_line_total := round((v_item->>'amount')::numeric, 2);
    v_unit := trim(coalesce(v_item->>'unit', ''));
    SELECT * INTO v_material FROM pos.raw_materials m WHERE m.id = (v_item->>'material_id')::uuid AND m.company_id = p_company_id;
    IF v_material.id IS NULL THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 OR v_line_total IS NULL OR v_line_total <= 0 OR v_unit = '' THEN RAISE EXCEPTION 'purchase_invalid'; END IF;

    INSERT INTO pos.purchase_items (
      purchase_id, company_id, branch_id, line_number, material_id, product_name, quantity, unit, unit_cost,
      discount_amount, line_total, stock_change
    ) VALUES (
      v_purchase.id, p_company_id, p_branch_id, v_line, v_material.id, v_material.name, v_qty, v_unit,
      round(v_line_total / v_qty, 4), 0, v_line_total, 0
    );
    -- The next purchase of this material starts with the unit it was last bought in.
    UPDATE pos.raw_materials m SET unit = v_unit WHERE m.id = v_material.id AND m.unit <> v_unit;
    v_lines_total := v_lines_total + v_line_total;
  END LOOP;
  -- The lines less the invoice discount, plus tax added on top, is the Net Total.
  IF abs(v_lines_total - v_purchase.subtotal) > 0.005 OR v_purchase.invoice_discount > v_lines_total + 0.005 THEN
    RAISE EXCEPTION 'purchase_changed';
  END IF;
  IF abs(v_lines_total - v_purchase.invoice_discount
       + CASE WHEN v_purchase.prices_include_tax THEN 0 ELSE v_purchase.tax_total END - v_total) > 0.005 THEN
    RAISE EXCEPTION 'purchase_changed';
  END IF;

  FOR v_pay IN SELECT * FROM jsonb_array_elements(coalesce(p_purchase->'payments', '[]'::jsonb)) LOOP
    v_amount := round((v_pay->>'amount')::numeric, 2);
    IF v_amount IS NULL OR v_amount <= 0 THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
    v_shift := NULL;
    IF v_pay->>'method' = 'cash' THEN
      SELECT * INTO v_shift FROM pos.shifts s
      WHERE s.id = (v_pay->>'shift_id')::uuid AND s.company_id = p_company_id AND s.branch_id = p_branch_id AND s.status = 'open'
      FOR UPDATE;
      IF v_shift.id IS NULL THEN RAISE EXCEPTION 'cash_box_closed'; END IF;
    END IF;
    INSERT INTO pos.purchase_payments (
      purchase_id, company_id, branch_id, method, amount, reference, shift_id, shift_cashier_name, created_by, created_by_name
    ) VALUES (
      v_purchase.id, p_company_id, p_branch_id, v_pay->>'method', v_amount, nullif(trim(coalesce(v_pay->>'reference', '')), ''),
      v_shift.id, v_shift.user_name, p_user_id, coalesce(v_name, 'User')
    );
    v_paid := v_paid + v_amount;
  END LOOP;
  IF v_paid > v_total + 0.005 THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
  UPDATE pos.purchases p SET paid_total = v_paid WHERE p.id = v_purchase.id;

  RETURN jsonb_build_object('id', v_purchase.id, 'purchase_number', v_purchase.purchase_number, 'duplicate', false);
END;
$function$;
REVOKE ALL ON FUNCTION pos.record_material_purchase(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.record_material_purchase(uuid, uuid, uuid, jsonb) TO service_role;