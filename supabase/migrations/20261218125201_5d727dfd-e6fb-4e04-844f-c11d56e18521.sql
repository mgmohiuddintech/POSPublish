-- Sales (transaction) tables. Rows are written by the server only; browsers read under RLS.

CREATE TABLE pos.retails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  invoice_number text NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'partially_returned', 'returned', 'void')),
  order_type text NOT NULL DEFAULT 'dine_in' CHECK (order_type IN ('dine_in', 'takeaway')),
  table_id uuid REFERENCES pos.dining_tables(id) ON DELETE SET NULL,
  table_name text,
  customer_id uuid REFERENCES pos.customers(id) ON DELETE SET NULL,
  customer_name text,
  customer_mobile text,
  currency text NOT NULL DEFAULT 'SAR',
  item_count numeric(12,3) NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  vat_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (vat_percent >= 0 AND vat_percent <= 100),
  vat_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (vat_total >= 0),
  total numeric(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  paid_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
  change_due numeric(12,2) NOT NULL DEFAULT 0 CHECK (change_due >= 0),
  returned_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (returned_total >= 0),
  note text,
  cashier_id uuid,
  cashier_name text NOT NULL,
  sold_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, invoice_number)
);
CREATE INDEX retails_company_id_idx ON pos.retails (company_id);
CREATE INDEX retails_branch_sold_idx ON pos.retails (branch_id, sold_at DESC);
CREATE INDEX retails_customer_id_idx ON pos.retails (customer_id);
CREATE INDEX retails_table_id_idx ON pos.retails (table_id);
CREATE INDEX retails_cashier_id_idx ON pos.retails (cashier_id);

CREATE TABLE pos.retail_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_id uuid NOT NULL REFERENCES pos.retails(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  line_number integer NOT NULL CHECK (line_number > 0),
  product_id uuid REFERENCES pos.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  product_code text,
  group_name text,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_subtotal numeric(12,2) NOT NULL CHECK (line_subtotal >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  vat_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  returned_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (retail_id, line_number),
  CHECK (returned_quantity <= quantity)
);
CREATE INDEX retail_items_company_id_idx ON pos.retail_items (company_id);
CREATE INDEX retail_items_branch_id_idx ON pos.retail_items (branch_id);
CREATE INDEX retail_items_product_id_idx ON pos.retail_items (product_id);

CREATE TABLE pos.retail_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_id uuid NOT NULL REFERENCES pos.retails(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('cash', 'card', 'bank_transfer', 'prepaid_balance', 'loyalty_points', 'other')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  tendered numeric(12,2) CHECK (tendered >= 0),
  change_given numeric(12,2) NOT NULL DEFAULT 0 CHECK (change_given >= 0),
  reference text,
  created_by uuid,
  created_by_name text NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retail_payments_retail_id_idx ON pos.retail_payments (retail_id);
CREATE INDEX retail_payments_company_id_idx ON pos.retail_payments (company_id);
CREATE INDEX retail_payments_branch_paid_idx ON pos.retail_payments (branch_id, paid_at DESC);

CREATE TABLE pos.retail_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_id uuid NOT NULL REFERENCES pos.retails(id) ON DELETE CASCADE,
  retail_item_id uuid REFERENCES pos.retail_items(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('offer', 'order_discount', 'customer_discount')),
  promotion_id uuid REFERENCES pos.promotions(id) ON DELETE SET NULL,
  discount_option_id uuid REFERENCES pos.discount_options(id) ON DELETE SET NULL,
  name text NOT NULL,
  type text CHECK (type IN ('percent', 'amount')),
  value numeric(12,2) CHECK (value >= 0),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retail_discounts_retail_id_idx ON pos.retail_discounts (retail_id);
CREATE INDEX retail_discounts_retail_item_id_idx ON pos.retail_discounts (retail_item_id);
CREATE INDEX retail_discounts_company_id_idx ON pos.retail_discounts (company_id);
CREATE INDEX retail_discounts_branch_id_idx ON pos.retail_discounts (branch_id);
CREATE INDEX retail_discounts_promotion_id_idx ON pos.retail_discounts (promotion_id);
CREATE INDEX retail_discounts_discount_option_id_idx ON pos.retail_discounts (discount_option_id);

CREATE TABLE pos.retail_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_id uuid NOT NULL REFERENCES pos.retails(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  return_number text NOT NULL,
  customer_id uuid REFERENCES pos.customers(id) ON DELETE SET NULL,
  reason text NOT NULL,
  note text,
  subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  vat_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (vat_total >= 0),
  total numeric(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  refunded_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (refunded_total >= 0),
  created_by uuid,
  created_by_name text NOT NULL,
  returned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, return_number)
);
CREATE INDEX retail_returns_retail_id_idx ON pos.retail_returns (retail_id);
CREATE INDEX retail_returns_company_id_idx ON pos.retail_returns (company_id);
CREATE INDEX retail_returns_branch_returned_idx ON pos.retail_returns (branch_id, returned_at DESC);
CREATE INDEX retail_returns_customer_id_idx ON pos.retail_returns (customer_id);

CREATE TABLE pos.retail_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_return_id uuid NOT NULL REFERENCES pos.retail_returns(id) ON DELETE CASCADE,
  retail_item_id uuid NOT NULL REFERENCES pos.retail_items(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  product_id uuid REFERENCES pos.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_subtotal numeric(12,2) NOT NULL CHECK (line_subtotal >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  vat_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  restocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retail_return_items_return_id_idx ON pos.retail_return_items (retail_return_id);
CREATE INDEX retail_return_items_retail_item_id_idx ON pos.retail_return_items (retail_item_id);
CREATE INDEX retail_return_items_company_id_idx ON pos.retail_return_items (company_id);
CREATE INDEX retail_return_items_branch_id_idx ON pos.retail_return_items (branch_id);
CREATE INDEX retail_return_items_product_id_idx ON pos.retail_return_items (product_id);

CREATE TABLE pos.retail_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_return_id uuid NOT NULL REFERENCES pos.retail_returns(id) ON DELETE CASCADE,
  retail_payment_id uuid REFERENCES pos.retail_payments(id) ON DELETE SET NULL,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('cash', 'card', 'bank_transfer', 'prepaid_balance', 'loyalty_points', 'other')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reference text,
  created_by uuid,
  created_by_name text NOT NULL,
  refunded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retail_refunds_return_id_idx ON pos.retail_refunds (retail_return_id);
CREATE INDEX retail_refunds_payment_id_idx ON pos.retail_refunds (retail_payment_id);
CREATE INDEX retail_refunds_company_id_idx ON pos.retail_refunds (company_id);
CREATE INDEX retail_refunds_branch_refunded_idx ON pos.retail_refunds (branch_id, refunded_at DESC);

CREATE TABLE pos.retail_return_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  retail_return_id uuid NOT NULL REFERENCES pos.retail_returns(id) ON DELETE CASCADE,
  retail_return_item_id uuid REFERENCES pos.retail_return_items(id) ON DELETE CASCADE,
  retail_discount_id uuid REFERENCES pos.retail_discounts(id) ON DELETE SET NULL,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('offer', 'order_discount', 'customer_discount')),
  name text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retail_return_discounts_return_id_idx ON pos.retail_return_discounts (retail_return_id);
CREATE INDEX retail_return_discounts_return_item_id_idx ON pos.retail_return_discounts (retail_return_item_id);
CREATE INDEX retail_return_discounts_discount_id_idx ON pos.retail_return_discounts (retail_discount_id);
CREATE INDEX retail_return_discounts_company_id_idx ON pos.retail_return_discounts (company_id);
CREATE INDEX retail_return_discounts_branch_id_idx ON pos.retail_return_discounts (branch_id);

-- Points history: one row per change; pos.customers.loyalty_points stays the current balance.
CREATE TABLE pos.customer_loyalty_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pos.branches(id) ON DELETE SET NULL,
  customer_id uuid NOT NULL REFERENCES pos.customers(id) ON DELETE CASCADE,
  retail_id uuid REFERENCES pos.retails(id) ON DELETE SET NULL,
  retail_return_id uuid REFERENCES pos.retail_returns(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('earned', 'redeemed', 'reversed', 'adjusted')),
  points integer NOT NULL CHECK (points <> 0),
  balance_after integer NOT NULL,
  note text,
  created_by uuid,
  created_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_loyalty_points_customer_created_idx ON pos.customer_loyalty_points (customer_id, created_at DESC);
CREATE INDEX customer_loyalty_points_company_id_idx ON pos.customer_loyalty_points (company_id);
CREATE INDEX customer_loyalty_points_branch_id_idx ON pos.customer_loyalty_points (branch_id);
CREATE INDEX customer_loyalty_points_retail_id_idx ON pos.customer_loyalty_points (retail_id);
CREATE INDEX customer_loyalty_points_return_id_idx ON pos.customer_loyalty_points (retail_return_id);

GRANT SELECT ON pos.retails, pos.retail_items, pos.retail_payments, pos.retail_discounts, pos.retail_returns,
  pos.retail_return_items, pos.retail_refunds, pos.retail_return_discounts, pos.customer_loyalty_points TO authenticated;
GRANT ALL ON pos.retails, pos.retail_items, pos.retail_payments, pos.retail_discounts, pos.retail_returns,
  pos.retail_return_items, pos.retail_refunds, pos.retail_return_discounts, pos.customer_loyalty_points TO service_role;

ALTER TABLE pos.retails ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.retail_return_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.customer_loyalty_points ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read sales of branches they can open" ON pos.retails FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retails.branch_id));
CREATE POLICY "Users read sale items of branches they can open" ON pos.retail_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_items.branch_id));
CREATE POLICY "Users read sale payments of branches they can open" ON pos.retail_payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_payments.branch_id));
CREATE POLICY "Users read sale discounts of branches they can open" ON pos.retail_discounts FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_discounts.branch_id));
CREATE POLICY "Users read returns of branches they can open" ON pos.retail_returns FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_returns.branch_id));
CREATE POLICY "Users read return items of branches they can open" ON pos.retail_return_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_return_items.branch_id));
CREATE POLICY "Users read refunds of branches they can open" ON pos.retail_refunds FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_refunds.branch_id));
CREATE POLICY "Users read return discounts of branches they can open" ON pos.retail_return_discounts FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = retail_return_discounts.branch_id));
CREATE POLICY "Company admins read loyalty points history" ON pos.customer_loyalty_points FOR SELECT TO authenticated
  USING (pos.has_staff_role((SELECT auth.uid()), company_id, 'admin'::staff_role));

CREATE TRIGGER update_retails_updated_at BEFORE UPDATE ON pos.retails
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();