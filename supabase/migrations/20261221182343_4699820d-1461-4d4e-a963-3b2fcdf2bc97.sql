ALTER TABLE pos.shifts
  ADD COLUMN opening_from_shift_id uuid REFERENCES pos.shifts(id) ON DELETE SET NULL,
  ADD COLUMN opening_from_name text,
  ADD COLUMN close_method text CHECK (close_method IS NULL OR close_method IN ('collected', 'transferred')),
  ADD COLUMN handover_user_id uuid,
  ADD COLUMN handover_user_name text,
  ADD COLUMN handover_status text CHECK (handover_status IS NULL OR handover_status IN ('pending', 'received')),
  ADD COLUMN received_cash numeric CHECK (received_cash IS NULL OR received_cash >= 0),
  ADD COLUMN received_at timestamptz;

COMMENT ON COLUMN pos.shifts.close_method IS 'collected: an authorized person took the cash with their code. transferred: handed to the next cashier.';
COMMENT ON COLUMN pos.shifts.handover_status IS 'pending until the next cashier confirms the cash when opening their shift.';

CREATE INDEX shifts_opening_from_idx ON pos.shifts (opening_from_shift_id);
-- One cashier has at most one handover waiting for them in a branch.
CREATE UNIQUE INDEX shifts_one_pending_handover_idx ON pos.shifts (branch_id, handover_user_id) WHERE handover_status = 'pending';

CREATE TABLE pos.user_authenticators (
  user_id uuid PRIMARY KEY,
  secret text NOT NULL,
  confirmed_at timestamptz,
  last_step bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON pos.user_authenticators TO service_role;
ALTER TABLE pos.user_authenticators ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_user_authenticators_updated_at
  BEFORE UPDATE ON pos.user_authenticators
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();