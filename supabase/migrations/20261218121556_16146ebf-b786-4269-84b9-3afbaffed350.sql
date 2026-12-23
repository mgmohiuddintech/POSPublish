CREATE SEQUENCE pos.held_order_reference_seq;

CREATE TABLE pos.held_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  reference text NOT NULL UNIQUE DEFAULT ('HLD-' || lpad(nextval('pos.held_order_reference_seq')::text, 6, '0')),
  draft jsonb NOT NULL,
  total numeric(12,2) NOT NULL DEFAULT 0,
  held_by uuid,
  held_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX held_orders_branch_held_idx ON pos.held_orders (branch_id, held_at DESC);
CREATE INDEX held_orders_company_id_idx ON pos.held_orders (company_id);

CREATE TABLE pos.dining_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, name)
);
CREATE INDEX dining_tables_company_id_idx ON pos.dining_tables (company_id);

CREATE TABLE pos.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  mobile text,
  card_number text,
  discount_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  membership_level text,
  loyalty_points integer NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  prepaid_balance numeric(12,2) NOT NULL DEFAULT 0 CHECK (prepaid_balance >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, card_number)
);
CREATE INDEX customers_company_mobile_idx ON pos.customers (company_id, mobile);

GRANT SELECT ON pos.held_orders, pos.dining_tables, pos.customers TO authenticated;
GRANT ALL ON pos.held_orders, pos.dining_tables, pos.customers TO service_role;
GRANT USAGE, SELECT ON SEQUENCE pos.held_order_reference_seq TO service_role;

ALTER TABLE pos.held_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.dining_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.customers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read held orders of branches they can open" ON pos.held_orders FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = held_orders.branch_id));
CREATE POLICY "Users read tables of branches they can open" ON pos.dining_tables FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = dining_tables.branch_id));
CREATE POLICY "Company users read customers" ON pos.customers FOR SELECT TO authenticated
  USING (pos.is_company_member((SELECT auth.uid()), company_id));

CREATE TRIGGER update_dining_tables_updated_at BEFORE UPDATE ON pos.dining_tables
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_customers_updated_at BEFORE UPDATE ON pos.customers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "product-images read own company" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    AND pos.is_company_member((SELECT auth.uid()), ((storage.foldername(name))[1])::uuid)
  );