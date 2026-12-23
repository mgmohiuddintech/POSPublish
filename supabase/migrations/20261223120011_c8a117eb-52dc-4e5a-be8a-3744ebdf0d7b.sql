ALTER TABLE pos.purchase_payments ADD COLUMN client_request_id uuid;
CREATE UNIQUE INDEX purchase_payments_request_idx ON pos.purchase_payments (purchase_id, client_request_id) WHERE client_request_id IS NOT NULL;

-- Adds one payment to a purchase that still has an amount due. Cash comes out of the chosen open shift of the purchase's branch.
CREATE FUNCTION pos.pay_purchase(p_user_id uuid, p_company_id uuid, p_purchase_id uuid, p_payment jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_request uuid := nullif(p_payment->>'client_request_id', '')::uuid;
  v_purchase pos.purchases;
  v_amount numeric := round((p_payment->>'amount')::numeric, 2);
  v_shift pos.shifts;
  v_name text;
BEGIN
  SELECT * INTO v_purchase FROM pos.purchases p WHERE p.id = p_purchase_id AND p.company_id = p_company_id FOR UPDATE;
  IF v_purchase.id IS NULL THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
  IF v_request IS NOT NULL AND EXISTS (SELECT 1 FROM pos.purchase_payments pp WHERE pp.purchase_id = p_purchase_id AND pp.client_request_id = v_request) THEN
    RETURN jsonb_build_object('id', v_purchase.id, 'duplicate', true);
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
  IF p_payment->>'method' NOT IN ('cash', 'visa', 'mastercard', 'bank_transfer') THEN RAISE EXCEPTION 'purchase_invalid'; END IF;
  -- Someone else paid meanwhile: the due the user saw is no longer there.
  IF v_amount > v_purchase.total - v_purchase.paid_total + 0.005 THEN RAISE EXCEPTION 'purchase_changed'; END IF;

  IF p_payment->>'method' = 'cash' THEN
    SELECT * INTO v_shift FROM pos.shifts s
    WHERE s.id = (p_payment->>'shift_id')::uuid AND s.company_id = p_company_id AND s.branch_id = v_purchase.branch_id AND s.status = 'open'
    FOR UPDATE;
    IF v_shift.id IS NULL THEN RAISE EXCEPTION 'cash_box_closed'; END IF;
  END IF;
  SELECT coalesce(nullif(trim(pr.full_name), ''), pr.username) INTO v_name FROM pos.profiles pr WHERE pr.id = p_user_id;

  INSERT INTO pos.purchase_payments (
    purchase_id, company_id, branch_id, method, amount, reference, shift_id, shift_cashier_name, created_by, created_by_name, client_request_id
  ) VALUES (
    v_purchase.id, p_company_id, v_purchase.branch_id, p_payment->>'method', v_amount, nullif(trim(coalesce(p_payment->>'reference', '')), ''),
    v_shift.id, v_shift.user_name, p_user_id, coalesce(v_name, 'User'), v_request
  );
  UPDATE pos.purchases p SET paid_total = p.paid_total + v_amount WHERE p.id = v_purchase.id;
  RETURN jsonb_build_object('id', v_purchase.id, 'duplicate', false);
END;
$function$;
REVOKE ALL ON FUNCTION pos.pay_purchase(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.pay_purchase(uuid, uuid, uuid, jsonb) TO service_role;