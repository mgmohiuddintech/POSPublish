ALTER TABLE pos.shifts
  ADD COLUMN IF NOT EXISTS handover_cash numeric(14,2) CHECK (handover_cash IS NULL OR handover_cash >= 0),
  ADD COLUMN IF NOT EXISTS handover_reason text,
  ADD COLUMN IF NOT EXISTS handover_fixed_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS handover_fixed_by_name text,
  ADD COLUMN IF NOT EXISTS handover_fixed_at timestamptz;

COMMENT ON COLUMN pos.shifts.handover_cash IS 'The amount a manager or admin corrected the handed-over cash to, when the cash box did not hold what the closing cashier counted; null when never corrected. The next cashier opens with exactly this amount.';
COMMENT ON COLUMN pos.shifts.handover_reason IS 'Why the handed-over amount was corrected.';