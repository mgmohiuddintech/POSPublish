ALTER TABLE pos.retails ADD COLUMN client_request_id uuid;
CREATE UNIQUE INDEX retails_branch_request_idx ON pos.retails (branch_id, client_request_id);

-- The last invoice and return number given out in each branch.
CREATE TABLE pos.branch_counters (
  branch_id uuid PRIMARY KEY REFERENCES pos.branches(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  last_invoice bigint NOT NULL DEFAULT 0,
  last_return bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX branch_counters_company_id_idx ON pos.branch_counters (company_id);
GRANT ALL ON pos.branch_counters TO service_role;
ALTER TABLE pos.branch_counters ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Reject browser access to branch counters" ON pos.branch_counters FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE TRIGGER update_branch_counters_updated_at BEFORE UPDATE ON pos.branch_counters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- One sale saved whole: header, items, discounts, payment and the stock it uses. Called by the server only,
-- with amounts the server has already worked out.
CREATE OR REPLACE FUNCTION pos.record_sale(p_user_id uuid, p_company_id uuid, p_branch_id uuid, p_sale jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_request uuid := nullif(p_sale->>'client_request_id', '')::uuid;
  v_existing pos.retails;
  v_allow_negative boolean := coalesce((p_sale->>'allow_negative_stock')::boolean, false);
  v_stock record;
  v_current integer;
  v_number bigint;
  v_name text;
  v_retail pos.retails;
  v_item jsonb;
  v_item_id uuid;
  v_item_ids jsonb := '{}'::jsonb;
  v_discount jsonb;
  v_payment jsonb := p_sale->'payment';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = p_branch_id AND b.company_id = p_company_id AND b.active) THEN
    RAISE EXCEPTION 'branch_not_found';
  END IF;
  IF jsonb_array_length(coalesce(p_sale->'items', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'empty_sale';
  END IF;

  -- The same checkout sent twice (a retry after a lost reply) is saved once.
  IF v_request IS NOT NULL THEN
    SELECT * INTO v_existing FROM pos.retails r WHERE r.branch_id = p_branch_id AND r.client_request_id = v_request;
    IF v_existing.id IS NOT NULL THEN
      RETURN jsonb_build_object('id', v_existing.id, 'invoice_number', v_existing.invoice_number,
        'sold_at', v_existing.sold_at, 'cashier_name', v_existing.cashier_name, 'duplicate', true);
    END IF;
  END IF;

  FOR v_stock IN
    SELECT (i->>'product_id')::uuid AS product_id, ceil(sum((i->>'quantity')::numeric))::integer AS quantity
    FROM jsonb_array_elements(p_sale->'items') i
    JOIN pos.products p ON p.id = (i->>'product_id')::uuid AND p.company_id = p_company_id AND p.track_stock
    GROUP BY 1 ORDER BY 1
  LOOP
    INSERT INTO pos.product_stock (branch_id, product_id, company_id, quantity)
    VALUES (p_branch_id, v_stock.product_id, p_company_id, 0)
    ON CONFLICT (branch_id, product_id) DO NOTHING;
    SELECT ps.quantity INTO v_current FROM pos.product_stock ps
    WHERE ps.branch_id = p_branch_id AND ps.product_id = v_stock.product_id FOR UPDATE;
    IF v_current - v_stock.quantity < 0 AND NOT v_allow_negative THEN
      RAISE EXCEPTION 'insufficient_stock';
    END IF;
    UPDATE pos.product_stock ps SET quantity = v_current - v_stock.quantity
    WHERE ps.branch_id = p_branch_id AND ps.product_id = v_stock.product_id;
  END LOOP;

  INSERT INTO pos.branch_counters (branch_id, company_id, last_invoice)
  VALUES (p_branch_id, p_company_id, 1)
  ON CONFLICT (branch_id) DO UPDATE SET last_invoice = pos.branch_counters.last_invoice + 1
  RETURNING last_invoice INTO v_number;

  SELECT coalesce(nullif(trim(pr.full_name), ''), pr.username) INTO v_name
  FROM pos.profiles pr WHERE pr.id = p_user_id;

  INSERT INTO pos.retails (
    company_id, branch_id, invoice_number, order_type, table_id, table_name, customer_id, customer_name,
    customer_mobile, currency, item_count, subtotal, discount_total, vat_percent, vat_total, total,
    paid_total, change_due, cashier_id, cashier_name, client_request_id
  ) VALUES (
    p_company_id, p_branch_id, 'INV-' || lpad(v_number::text, 6, '0'),
    coalesce(p_sale->>'order_type', 'dine_in'),
    (SELECT t.id FROM pos.dining_tables t WHERE t.branch_id = p_branch_id AND t.name = p_sale->>'table_name'),
    nullif(p_sale->>'table_name', ''),
    (SELECT c.id FROM pos.customers c WHERE c.id = nullif(p_sale->>'customer_id', '')::uuid AND c.company_id = p_company_id),
    nullif(p_sale->>'customer_name', ''), nullif(p_sale->>'customer_mobile', ''),
    coalesce(p_sale->>'currency', 'SAR'),
    (p_sale->>'item_count')::numeric, (p_sale->>'subtotal')::numeric, (p_sale->>'discount_total')::numeric,
    coalesce((p_sale->>'vat_percent')::numeric, 0), coalesce((p_sale->>'vat_total')::numeric, 0),
    (p_sale->>'total')::numeric, (p_sale->>'paid_total')::numeric, (p_sale->>'change_due')::numeric,
    p_user_id, coalesce(v_name, 'User'), v_request
  ) RETURNING * INTO v_retail;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_sale->'items') LOOP
    INSERT INTO pos.retail_items (
      retail_id, company_id, branch_id, line_number, product_id, product_name, product_code, group_name,
      quantity, unit_price, line_subtotal, discount_amount, vat_amount, line_total
    ) VALUES (
      v_retail.id, p_company_id, p_branch_id, (v_item->>'line_number')::integer,
      (v_item->>'product_id')::uuid, v_item->>'product_name', nullif(v_item->>'product_code', ''),
      nullif(v_item->>'group_name', ''), (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric,
      (v_item->>'line_subtotal')::numeric, (v_item->>'discount_amount')::numeric,
      coalesce((v_item->>'vat_amount')::numeric, 0), (v_item->>'line_total')::numeric
    ) RETURNING id INTO v_item_id;
    v_item_ids := v_item_ids || jsonb_build_object(v_item->>'line_number', v_item_id);
  END LOOP;

  FOR v_discount IN SELECT * FROM jsonb_array_elements(coalesce(p_sale->'discounts', '[]'::jsonb)) LOOP
    INSERT INTO pos.retail_discounts (
      retail_id, retail_item_id, company_id, branch_id, source, promotion_id, discount_option_id, name, type, value, amount
    ) VALUES (
      v_retail.id, (v_item_ids->>(v_discount->>'line_number'))::uuid, p_company_id, p_branch_id,
      v_discount->>'source',
      (SELECT pm.id FROM pos.promotions pm WHERE pm.id = nullif(v_discount->>'promotion_id', '')::uuid AND pm.company_id = p_company_id),
      (SELECT d.id FROM pos.discount_options d WHERE d.id = nullif(v_discount->>'discount_option_id', '')::uuid AND d.company_id = p_company_id),
      v_discount->>'name', nullif(v_discount->>'type', ''), (v_discount->>'value')::numeric, (v_discount->>'amount')::numeric
    );
  END LOOP;

  IF v_payment IS NOT NULL AND jsonb_typeof(v_payment) = 'object' THEN
    INSERT INTO pos.retail_payments (
      retail_id, company_id, branch_id, method, amount, tendered, change_given, reference, created_by, created_by_name
    ) VALUES (
      v_retail.id, p_company_id, p_branch_id, v_payment->>'method', (v_payment->>'amount')::numeric,
      (v_payment->>'tendered')::numeric, coalesce((v_payment->>'change_given')::numeric, 0),
      nullif(v_payment->>'reference', ''), p_user_id, coalesce(v_name, 'User')
    );
  END IF;

  RETURN jsonb_build_object('id', v_retail.id, 'invoice_number', v_retail.invoice_number,
    'sold_at', v_retail.sold_at, 'cashier_name', v_retail.cashier_name, 'duplicate', false);
END;
$function$;

REVOKE EXECUTE ON FUNCTION pos.record_sale(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.record_sale(uuid, uuid, uuid, jsonb) TO service_role;