ALTER TABLE pos.retail_payments DROP CONSTRAINT retail_payments_method_check;

ALTER TABLE pos.retail_payments
  ADD CONSTRAINT retail_payments_method_check
  CHECK (method = ANY (ARRAY['cash'::text, 'card'::text, 'visa'::text, 'mastercard'::text, 'bank_transfer'::text, 'prepaid_balance'::text, 'loyalty_points'::text, 'platform'::text, 'other'::text]));