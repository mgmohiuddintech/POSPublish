ALTER TABLE pos.retail_refunds DROP CONSTRAINT IF EXISTS retail_refunds_method_check;
ALTER TABLE pos.retail_refunds ADD CONSTRAINT retail_refunds_method_check
  CHECK (method = ANY (ARRAY['cash','card','visa','mastercard','bank_transfer','prepaid_balance','loyalty_points','platform','other']));

ALTER TABLE pos.retail_returns
  ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES pos.shifts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS client_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS retail_returns_request_idx ON pos.retail_returns (branch_id, client_request_id) WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS retail_returns_shift_idx ON pos.retail_returns (shift_id);
CREATE INDEX IF NOT EXISTS retail_returns_branch_time_idx ON pos.retail_returns (branch_id, returned_at);
CREATE INDEX IF NOT EXISTS retail_refunds_payment_idx ON pos.retail_refunds (retail_payment_id);

ALTER TABLE pos.branch_counters ADD COLUMN IF NOT EXISTS last_return bigint NOT NULL DEFAULT 0;

-- Saves one sales return: the server has already worked out the amounts; this checks them against
-- the invoice under a lock (nothing returned or refunded twice) and writes everything at once.
CREATE OR REPLACE FUNCTION pos.record_return(
  p_user_id uuid, p_company_id uuid, p_branch_id uuid, p_retail_id uuid, p_shift_id uuid, p_return jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_request uuid := nullif(p_return->>'client_request_id', '')::uuid;
  v_existing pos.retail_returns;
  v_retail pos.retails;
  v_item jsonb;
  v_line pos.retail_items;
  v_qty numeric;
  v_refund jsonb;
  v_payment pos.retail_payments;
  v_amount numeric;
  v_done numeric;
  v_total numeric := round(coalesce((p_return->>'total')::numeric, 0), 2);
  v_items_total numeric := 0;
  v_refunds_total numeric := 0;
  v_number bigint;
  v_name text;
  v_return pos.retail_returns;
  v_return_item uuid;
  v_track boolean;
BEGIN
  IF v_request IS NOT NULL THEN
    SELECT * INTO v_existing FROM pos.retail_returns r WHERE r.branch_id = p_branch_id AND r.client_request_id = v_request;
    IF v_existing.id IS NOT NULL THEN
      RETURN jsonb_build_object('id', v_existing.id, 'return_number', v_existing.return_number,
        'returned_at', v_existing.returned_at, 'total', v_existing.total, 'duplicate', true);
    END IF;
  END IF;

  SELECT * INTO v_retail FROM pos.retails r
  WHERE r.id = p_retail_id AND r.company_id = p_company_id AND r.branch_id = p_branch_id AND r.status <> 'voided'
  FOR UPDATE;
  IF v_retail.id IS NULL THEN RAISE EXCEPTION 'sale_not_found'; END IF;
  IF trim(coalesce(p_return->>'reason', '')) = '' THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF jsonb_array_length(coalesce(p_return->'items', '[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'empty_return'; END IF;
  IF v_total < 0 OR v_retail.returned_total + v_total > v_retail.total + 0.005 THEN RAISE EXCEPTION 'return_too_much'; END IF;

  SELECT coalesce(nullif(trim(pr.full_name), ''), pr.username) INTO v_name FROM pos.profiles pr WHERE pr.id = p_user_id;

  INSERT INTO pos.branch_counters (branch_id, company_id, last_invoice, last_return)
  VALUES (p_branch_id, p_company_id, 0, 1)
  ON CONFLICT (branch_id) DO UPDATE SET last_return = pos.branch_counters.last_return + 1
  RETURNING last_return INTO v_number;

  INSERT INTO pos.retail_returns (
    retail_id, company_id, branch_id, return_number, customer_id, reason, note,
    subtotal, discount_total, vat_total, total, refunded_total, created_by, created_by_name, shift_id, client_request_id
  ) VALUES (
    v_retail.id, p_company_id, p_branch_id, 'RET-' || lpad(v_number::text, 6, '0'), v_retail.customer_id,
    trim(p_return->>'reason'), nullif(trim(coalesce(p_return->>'note', '')), ''),
    round(coalesce((p_return->>'subtotal')::numeric, 0), 2), round(coalesce((p_return->>'discount_total')::numeric, 0), 2),
    round(coalesce((p_return->>'vat_total')::numeric, 0), 2), v_total, v_total, p_user_id, coalesce(v_name, 'User'), p_shift_id, v_request
  ) RETURNING * INTO v_return;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_return->'items') LOOP
    v_qty := (v_item->>'quantity')::numeric;
    SELECT * INTO v_line FROM pos.retail_items i
    WHERE i.id = (v_item->>'retail_item_id')::uuid AND i.retail_id = v_retail.id FOR UPDATE;
    IF v_line.id IS NULL THEN RAISE EXCEPTION 'sale_not_found'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 OR v_line.returned_quantity + v_qty > v_line.quantity THEN RAISE EXCEPTION 'return_too_much'; END IF;

    UPDATE pos.retail_items i SET returned_quantity = i.returned_quantity + v_qty WHERE i.id = v_line.id;

    v_track := false;
    IF v_line.product_id IS NOT NULL THEN
      SELECT p.track_stock INTO v_track FROM pos.products p WHERE p.id = v_line.product_id AND p.company_id = p_company_id;
      IF coalesce(v_track, false) THEN
        INSERT INTO pos.product_stock (branch_id, product_id, company_id, quantity)
        VALUES (p_branch_id, v_line.product_id, p_company_id, ceil(v_qty)::integer)
        ON CONFLICT (branch_id, product_id) DO UPDATE SET quantity = pos.product_stock.quantity + ceil(v_qty)::integer;
      END IF;
    END IF;

    INSERT INTO pos.retail_return_items (
      retail_return_id, retail_item_id, company_id, branch_id, product_id, product_name, quantity, unit_price,
      line_subtotal, discount_amount, vat_amount, line_total, restocked
    ) VALUES (
      v_return.id, v_line.id, p_company_id, p_branch_id, v_line.product_id, v_line.product_name, v_qty, v_line.unit_price,
      round(coalesce((v_item->>'line_subtotal')::numeric, 0), 2), round(coalesce((v_item->>'discount_amount')::numeric, 0), 2),
      round(coalesce((v_item->>'vat_amount')::numeric, 0), 2), round(coalesce((v_item->>'line_total')::numeric, 0), 2),
      coalesce(v_track, false)
    ) RETURNING id INTO v_return_item;
    v_items_total := v_items_total + round(coalesce((v_item->>'line_total')::numeric, 0), 2);
  END LOOP;
  IF abs(v_items_total - v_total) > 0.005 THEN RAISE EXCEPTION 'return_changed'; END IF;

  FOR v_refund IN SELECT * FROM jsonb_array_elements(coalesce(p_return->'refunds', '[]'::jsonb)) LOOP
    v_amount := round((v_refund->>'amount')::numeric, 2);
    SELECT * INTO v_payment FROM pos.retail_payments rp
    WHERE rp.id = (v_refund->>'retail_payment_id')::uuid AND rp.retail_id = v_retail.id FOR UPDATE;
    IF v_payment.id IS NULL THEN RAISE EXCEPTION 'sale_not_found'; END IF;
    IF v_amount IS NULL OR v_amount <= 0 THEN RAISE EXCEPTION 'return_changed'; END IF;
    SELECT coalesce(sum(rf.amount), 0) INTO v_done FROM pos.retail_refunds rf WHERE rf.retail_payment_id = v_payment.id;
    IF v_done + v_amount > v_payment.amount + 0.005 THEN RAISE EXCEPTION 'return_too_much'; END IF;

    INSERT INTO pos.retail_refunds (
      retail_return_id, retail_payment_id, company_id, branch_id, method, amount, reference, created_by, created_by_name, platform
    ) VALUES (
      v_return.id, v_payment.id, p_company_id, p_branch_id, v_payment.method, v_amount, v_payment.reference, p_user_id,
      coalesce(v_name, 'User'), v_payment.platform
    );
    -- Paid from the customer's balance: the money goes back onto that balance.
    IF v_payment.method = 'prepaid_balance' AND v_retail.customer_id IS NOT NULL THEN
      UPDATE pos.customers c SET prepaid_balance = c.prepaid_balance + v_amount
      WHERE c.id = v_retail.customer_id AND c.company_id = p_company_id;
    END IF;
    v_refunds_total := v_refunds_total + v_amount;
  END LOOP;
  IF abs(v_refunds_total - v_total) > 0.005 THEN RAISE EXCEPTION 'return_changed'; END IF;

  UPDATE pos.retails r SET returned_total = r.returned_total + v_total WHERE r.id = v_retail.id;

  RETURN jsonb_build_object('id', v_return.id, 'return_number', v_return.return_number,
    'returned_at', v_return.returned_at, 'total', v_return.total, 'duplicate', false);
END;
$function$;

REVOKE ALL ON FUNCTION pos.record_return(uuid, uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.record_return(uuid, uuid, uuid, uuid, uuid, jsonb) TO service_role;

-- A shift's cash: refunds given during the shift come off what the cash box should hold.
CREATE OR REPLACE FUNCTION pos.shift_totals(p_shift_ids uuid[])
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
  GROUP BY rr.shift_id, rf.method, coalesce(rf.platform, '');
$function$;