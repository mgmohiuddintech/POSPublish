CREATE TABLE pos.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES pos.branches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  user_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_cash numeric NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  opened_at timestamptz NOT NULL DEFAULT now(),
  counted_cash numeric CHECK (counted_cash IS NULL OR counted_cash >= 0),
  closed_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX shifts_one_open_idx ON pos.shifts (branch_id, user_id) WHERE status = 'open';
CREATE INDEX shifts_branch_user_opened_idx ON pos.shifts (branch_id, user_id, opened_at DESC);
CREATE INDEX shifts_company_opened_idx ON pos.shifts (company_id, opened_at DESC);

GRANT ALL ON pos.shifts TO service_role;
ALTER TABLE pos.shifts ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_shifts_updated_at
  BEFORE UPDATE ON pos.shifts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE pos.retails ADD COLUMN shift_id uuid REFERENCES pos.shifts(id) ON DELETE SET NULL;
CREATE INDEX retails_shift_id_idx ON pos.retails (shift_id);

-- A new sale joins the cashier's shift that covers the time it was sold (also a sale taken without internet).
CREATE OR REPLACE FUNCTION pos.assign_sale_shift() RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pos', 'public'
AS $function$
BEGIN
  IF NEW.shift_id IS NULL AND NEW.cashier_id IS NOT NULL THEN
    SELECT s.id INTO NEW.shift_id
    FROM pos.shifts s
    WHERE s.branch_id = NEW.branch_id
      AND s.user_id = NEW.cashier_id
      AND s.opened_at <= NEW.sold_at
      AND (s.closed_at IS NULL OR s.closed_at >= NEW.sold_at)
    ORDER BY s.opened_at DESC
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION pos.assign_sale_shift() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER retails_assign_shift
  BEFORE INSERT ON pos.retails
  FOR EACH ROW EXECUTE FUNCTION pos.assign_sale_shift();