CREATE TABLE pos.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  purchase_number text NOT NULL,
  supplier_name text NOT NULL,
  supplier_vat_number text,
  supplier_invoice_number text,
  purchase_date date NOT NULL,
  note text,
  currency text NOT NULL DEFAULT 'SAR',
  subtotal numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  discount_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  invoice_discount numeric(14,2) NOT NULL DEFAULT 0 CHECK (invoice_discount >= 0),
  tax_percent numeric(6,3) NOT NULL DEFAULT 0 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  prices_include_tax boolean NOT NULL DEFAULT false,
  tax_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  total numeric(14,2) NOT NULL CHECK (total >= 0),
  paid_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
  created_by uuid,
  created_by_name text NOT NULL,
  client_request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, purchase_number)
);
CREATE UNIQUE INDEX purchases_request_idx ON pos.purchases (branch_id, client_request_id) WHERE client_request_id IS NOT NULL;
CREATE INDEX purchases_company_date_idx ON pos.purchases (company_id, purchase_date);
CREATE INDEX purchases_branch_date_idx ON pos.purchases (branch_id, purchase_date);

CREATE TABLE pos.purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES pos.purchases(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  line_number integer NOT NULL,
  product_id uuid REFERENCES pos.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'Piece',
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
  stock_change integer NOT NULL DEFAULT 0
);
CREATE INDEX purchase_items_purchase_idx ON pos.purchase_items (purchase_id);
CREATE INDEX purchase_items_product_idx ON pos.purchase_items (product_id);
CREATE INDEX purchase_items_company_idx ON pos.purchase_items (company_id);
CREATE INDEX purchase_items_branch_idx ON pos.purchase_items (branch_id);

CREATE TABLE pos.purchase_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES pos.purchases(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method = ANY (ARRAY['cash','visa','mastercard','bank_transfer'])),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reference text,
  shift_id uuid REFERENCES pos.shifts(id) ON DELETE SET NULL,
  shift_cashier_name text,
  created_by uuid,
  created_by_name text NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_payments_purchase_idx ON pos.purchase_payments (purchase_id);
CREATE INDEX purchase_payments_shift_idx ON pos.purchase_payments (shift_id);
CREATE INDEX purchase_payments_company_idx ON pos.purchase_payments (company_id);
CREATE INDEX purchase_payments_branch_idx ON pos.purchase_payments (branch_id);

GRANT ALL ON pos.purchases, pos.purchase_items, pos.purchase_payments TO service_role;
ALTER TABLE pos.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.purchase_payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE pos.branch_counters ADD COLUMN IF NOT EXISTS last_purchase bigint NOT NULL DEFAULT 0;

-- A shift's cash: refunds and cash purchases paid from the box come off what it should hold.
DROP FUNCTION IF EXISTS pos.shift_totals(uuid[]);
CREATE FUNCTION pos.shift_totals(p_shift_ids uuid[])
 RETURNS TABLE(shift_id uuid, kind text, method text, platform text, sales_count bigint, amount numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pos', 'public'
AS $function$
  SELECT r.shift_id, 'sales'::text, ''::text, ''::text, count(*), coalesce(sum(r.total), 0)
  FROM pos.retails r
  WHERE r.shift_id = ANY (p_shift_ids) AND r.status <> 'voided'
  GROUP BY r.shift_id
  UNION ALL
  SELECT r.shift_id, 'payment'::text, rp.method, coalesce(rp.platform, ''), count(*), coalesce(sum(rp.amount), 0)
  FROM pos.retail_payments rp
  JOIN pos.retails r ON r.id = rp.retail_id
  WHERE r.shift_id = ANY (p_shift_ids) AND r.status <> 'voided'
  GROUP BY r.shift_id, rp.method, coalesce(rp.platform, '')
  UNION ALL
  SELECT rr.shift_id, 'refund'::text, rf.method, coalesce(rf.platform, ''), count(*), coalesce(sum(rf.amount), 0)
  FROM pos.retail_refunds rf
  JOIN pos.retail_returns rr ON rr.id = rf.retail_return_id
  WHERE rr.shift_id = ANY (p_shift_ids)
  GROUP BY rr.shift_id, rf.method, coalesce(rf.platform, '')
  UNION ALL
  SELECT pp.shift_id, 'purchase'::text, pp.method, ''::text, count(*), coalesce(sum(pp.amount), 0)
  FROM pos.purchase_payments pp
  WHERE pp.shift_id = ANY (p_shift_ids) AND pp.method = 'cash'
  GROUP BY pp.shift_id, pp.method;
$function$;
REVOKE ALL ON FUNCTION pos.shift_totals(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.shift_totals(uuid[]) TO service_role;

-- Saves one purchase: the server has already worked out the amounts; this checks them again,
-- adds the stock and takes cash from the chosen open shifts, all at once.
CREATE OR REPLACE FUNCTION pos.record_purchase(p_user_id uuid, p_company_id uuid, p_branch_id uuid, p_purchase jsonb)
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
  v_product pos.products;
  v_qty numeric;
  v_change integer;
  v_after integer;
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
    company_id, branch_id, purchase_number, supplier_name, supplier_vat_number, supplier_invoice_number, purchase_date, note,
    currency, subtotal, discount_total, invoice_discount, tax_percent, prices_include_tax, tax_total, total, paid_total,
    created_by, created_by_name, client_request_id
  ) VALUES (
    p_company_id, p_branch_id, 'PUR-' || lpad(v_number::text, 6, '0'), trim(p_purchase->>'supplier_name'),
    nullif(trim(coalesce(p_purchase->>'supplier_vat_number', '')), ''), nullif(trim(coalesce(p_purchase->>'supplier_invoice_number', '')), ''),
    (p_purchase->>'purchase_date')::date, nullif(trim(coalesce(p_purchase->>'note', '')), ''),
    coalesce(nullif(p_purchase->>'currency', ''), 'SAR'),
    round((p_purchase->>'subtotal')::numeric, 2), round(coalesce((p_purchase->>'discount_total')::numeric, 0), 2),
    round(coalesce((p_purchase->>'invoice_discount')::numeric, 0), 2), coalesce((p_purchase->>'tax_percent')::numeric, 0),
    coalesce((p_purchase->>'prices_include_tax')::boolean, false), round(coalesce((p_purchase->>'tax_total')::numeric, 0), 2),
    v_total, 0, p_user_id, coalesce(v_name, 'User'), v_request
  ) RETURNING * INTO v_purchase;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_purchase->'items') LOOP
    v_line := v_line + 1;
    v_qty := (v_item->>'quantity')::numeric;
    SELECT * INTO v_product FROM pos.products p WHERE p.id = (v_item->>'product_id')::uuid AND p.company_id = p_company_id;
    IF v_product.id IS NULL THEN RAISE EXCEPTION 'product_not_found'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'purchase_invalid'; END IF;

    v_change := 0;
    IF v_product.track_stock THEN
      v_change := floor(v_qty * v_product.stock_per_unit + 0.000000001)::integer;
      IF v_change > 0 THEN
        INSERT INTO pos.product_stock (branch_id, product_id, company_id, quantity)
        VALUES (p_branch_id, v_product.id, p_company_id, v_change)
        ON CONFLICT (branch_id, product_id) DO UPDATE SET quantity = pos.product_stock.quantity + v_change
        RETURNING quantity INTO v_after;
        INSERT INTO pos.stock_transactions (
          company_id, branch_id, product_id, reference, type, product_name, quantity, unit,
          stock_change, stock_after, note, created_by, created_by_name
        ) VALUES (
          p_company_id, p_branch_id, v_product.id, 'SIN-' || lpad(nextval('pos.stock_reference_seq')::text, 6, '0'),
          'stock_in', v_product.name, v_qty, v_product.stock_unit, v_change, v_after,
          'Purchase ' || v_purchase.purchase_number, p_user_id, coalesce(v_name, 'User')
        );
      END IF;
    END IF;

    INSERT INTO pos.purchase_items (
      purchase_id, company_id, branch_id, line_number, product_id, product_name, quantity, unit, unit_cost,
      discount_amount, line_total, stock_change
    ) VALUES (
      v_purchase.id, p_company_id, p_branch_id, v_line, v_product.id, v_product.name, v_qty, v_product.stock_unit,
      round((v_item->>'unit_cost')::numeric, 2), round(coalesce((v_item->>'discount_amount')::numeric, 0), 2),
      round((v_item->>'line_total')::numeric, 2), v_change
    );
    v_lines_total := v_lines_total + round((v_item->>'line_total')::numeric, 2);
  END LOOP;
  -- The lines after their discounts, less the invoice discount, plus tax added on top, is the Net Total.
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
  IF v_paid > v_total + 0.005 THEN RAISE EXCEPTION 'purchase_overpaid'; END IF;
  UPDATE pos.purchases p SET paid_total = v_paid WHERE p.id = v_purchase.id;

  RETURN jsonb_build_object('id', v_purchase.id, 'purchase_number', v_purchase.purchase_number, 'duplicate', false);
END;
$function$;
REVOKE ALL ON FUNCTION pos.record_purchase(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.record_purchase(uuid, uuid, uuid, jsonb) TO service_role;