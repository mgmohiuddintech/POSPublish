CREATE TABLE pos.product_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE pos.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES pos.product_groups(id) ON DELETE RESTRICT,
  name text NOT NULL,
  code text,
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  image_url text,
  description text,
  ingredients text[] NOT NULL DEFAULT '{}',
  track_stock boolean NOT NULL DEFAULT true,
  stock_unit text NOT NULL DEFAULT 'Piece',
  stock_per_unit numeric(12,3) NOT NULL DEFAULT 1 CHECK (stock_per_unit > 0),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_company_id_idx ON pos.products (company_id);
CREATE INDEX products_group_id_idx ON pos.products (group_id);

CREATE TABLE pos.product_stock (
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES pos.products(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id)
);
CREATE INDEX product_stock_product_id_idx ON pos.product_stock (product_id);
CREATE INDEX product_stock_company_id_idx ON pos.product_stock (company_id);

CREATE SEQUENCE pos.stock_reference_seq;

CREATE TABLE pos.stock_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  product_id uuid REFERENCES pos.products(id) ON DELETE SET NULL,
  reference text NOT NULL UNIQUE,
  type text NOT NULL CHECK (type IN ('stock_in', 'stock_out')),
  product_name text NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL,
  stock_change integer NOT NULL,
  stock_after integer NOT NULL,
  reason text,
  note text,
  created_by uuid,
  created_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_transactions_branch_created_idx ON pos.stock_transactions (branch_id, created_at DESC);
CREATE INDEX stock_transactions_company_id_idx ON pos.stock_transactions (company_id);
CREATE INDEX stock_transactions_product_id_idx ON pos.stock_transactions (product_id);

CREATE TABLE pos.discount_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('percent', 'amount')),
  value numeric(12,2) NOT NULL CHECK (value > 0),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (type <> 'percent' OR value <= 100)
);
CREATE INDEX discount_options_company_id_idx ON pos.discount_options (company_id);

CREATE TABLE pos.promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('percent_off', 'buy_x_get_y', 'amount_off_order')),
  percent numeric(5,2) CHECK (percent > 0 AND percent <= 100),
  buy_quantity integer CHECK (buy_quantity > 0),
  free_quantity integer CHECK (free_quantity > 0),
  percent_off numeric(5,2) CHECK (percent_off > 0 AND percent_off <= 100),
  amount numeric(12,2) CHECK (amount > 0),
  min_order numeric(12,2) CHECK (min_order >= 0),
  scope_type text CHECK (scope_type IN ('all', 'category', 'product')),
  scope_group_id uuid REFERENCES pos.product_groups(id) ON DELETE CASCADE,
  scope_product_id uuid REFERENCES pos.products(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'percent_off' AND percent IS NOT NULL AND scope_type IS NOT NULL)
    OR (kind = 'buy_x_get_y' AND buy_quantity IS NOT NULL AND free_quantity IS NOT NULL AND scope_type IS NOT NULL)
    OR (kind = 'amount_off_order' AND amount IS NOT NULL AND min_order IS NOT NULL)
  ),
  CHECK (scope_type IS DISTINCT FROM 'category' OR scope_group_id IS NOT NULL),
  CHECK (scope_type IS DISTINCT FROM 'product' OR scope_product_id IS NOT NULL)
);
CREATE INDEX promotions_company_id_idx ON pos.promotions (company_id);
CREATE INDEX promotions_scope_group_id_idx ON pos.promotions (scope_group_id);
CREATE INDEX promotions_scope_product_id_idx ON pos.promotions (scope_product_id);

GRANT SELECT ON pos.product_groups, pos.products, pos.product_stock, pos.stock_transactions, pos.discount_options, pos.promotions TO authenticated;
GRANT ALL ON pos.product_groups, pos.products, pos.product_stock, pos.stock_transactions, pos.discount_options, pos.promotions TO service_role;
GRANT USAGE, SELECT ON SEQUENCE pos.stock_reference_seq TO service_role;

ALTER TABLE pos.product_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.product_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.stock_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.discount_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.promotions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Company users read item groups" ON pos.product_groups FOR SELECT TO authenticated
  USING (pos.is_company_member((SELECT auth.uid()), company_id));
CREATE POLICY "Company users read items" ON pos.products FOR SELECT TO authenticated
  USING (pos.is_company_member((SELECT auth.uid()), company_id));
CREATE POLICY "Company users read discounts" ON pos.discount_options FOR SELECT TO authenticated
  USING (pos.is_company_member((SELECT auth.uid()), company_id));
CREATE POLICY "Company users read offers" ON pos.promotions FOR SELECT TO authenticated
  USING (pos.is_company_member((SELECT auth.uid()), company_id));
CREATE POLICY "Users read stock of branches they can open" ON pos.product_stock FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = product_stock.branch_id));
CREATE POLICY "Users read stock history of branches they can open" ON pos.stock_transactions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = stock_transactions.branch_id));

CREATE TRIGGER update_product_groups_updated_at BEFORE UPDATE ON pos.product_groups
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_products_updated_at BEFORE UPDATE ON pos.products
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_product_stock_updated_at BEFORE UPDATE ON pos.product_stock
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_discount_options_updated_at BEFORE UPDATE ON pos.discount_options
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_promotions_updated_at BEFORE UPDATE ON pos.promotions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- One stock change and its history row, saved together. Called by the server only.
CREATE OR REPLACE FUNCTION pos.apply_stock_change(
  p_user_id uuid, p_company_id uuid, p_branch_id uuid, p_product_id uuid,
  p_type text, p_quantity numeric, p_reason text, p_note text
)
 RETURNS pos.stock_transactions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v_product pos.products;
  v_change integer;
  v_current integer;
  v_after integer;
  v_name text;
  v_row pos.stock_transactions;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = p_branch_id AND b.company_id = p_company_id AND b.active) THEN
    RAISE EXCEPTION 'branch_not_found';
  END IF;
  SELECT * INTO v_product FROM pos.products p
  WHERE p.id = p_product_id AND p.company_id = p_company_id AND p.active;
  IF v_product.id IS NULL THEN
    RAISE EXCEPTION 'product_not_found';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'invalid_quantity';
  END IF;

  IF p_type = 'stock_in' THEN
    v_change := floor(p_quantity * v_product.stock_per_unit + 0.000000001)::integer;
    IF v_change <= 0 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
  ELSIF p_type = 'stock_out' THEN
    IF p_quantity <> floor(p_quantity) THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
    IF trim(coalesce(p_reason, '')) = '' THEN RAISE EXCEPTION 'reason_required'; END IF;
    IF p_reason = 'Other' AND trim(coalesce(p_note, '')) = '' THEN RAISE EXCEPTION 'reason_required'; END IF;
    v_change := -p_quantity::integer;
  ELSE
    RAISE EXCEPTION 'invalid_type';
  END IF;

  INSERT INTO pos.product_stock (branch_id, product_id, company_id, quantity)
  VALUES (p_branch_id, p_product_id, p_company_id, 0)
  ON CONFLICT (branch_id, product_id) DO NOTHING;

  SELECT ps.quantity INTO v_current FROM pos.product_stock ps
  WHERE ps.branch_id = p_branch_id AND ps.product_id = p_product_id
  FOR UPDATE;

  v_after := v_current + v_change;
  IF v_change < 0 AND v_after < 0 THEN
    RAISE EXCEPTION 'insufficient_stock';
  END IF;

  UPDATE pos.product_stock ps SET quantity = v_after
  WHERE ps.branch_id = p_branch_id AND ps.product_id = p_product_id;

  SELECT coalesce(nullif(trim(pr.full_name), ''), pr.username) INTO v_name
  FROM pos.profiles pr WHERE pr.id = p_user_id;

  INSERT INTO pos.stock_transactions (
    company_id, branch_id, product_id, reference, type, product_name, quantity, unit,
    stock_change, stock_after, reason, note, created_by, created_by_name
  ) VALUES (
    p_company_id, p_branch_id, p_product_id,
    (CASE WHEN p_type = 'stock_in' THEN 'SIN-' ELSE 'SOUT-' END) || lpad(nextval('pos.stock_reference_seq')::text, 6, '0'),
    p_type, v_product.name, p_quantity,
    CASE WHEN p_type = 'stock_in' THEN v_product.stock_unit ELSE 'Piece' END,
    v_change, v_after,
    CASE WHEN p_type = 'stock_out' THEN trim(p_reason) END,
    nullif(trim(coalesce(p_note, '')), ''),
    p_user_id, coalesce(v_name, 'User')
  ) RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

REVOKE EXECUTE ON FUNCTION pos.apply_stock_change(uuid, uuid, uuid, uuid, text, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.apply_stock_change(uuid, uuid, uuid, uuid, text, numeric, text, text) TO service_role;