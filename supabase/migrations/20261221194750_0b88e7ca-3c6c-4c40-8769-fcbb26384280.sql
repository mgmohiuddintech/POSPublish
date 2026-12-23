ALTER TABLE pos.shifts
  ADD COLUMN IF NOT EXISTS device_hash text,
  ADD COLUMN IF NOT EXISTS closed_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS closed_by_name text;

COMMENT ON COLUMN pos.shifts.device_hash IS 'Fingerprint of the till device the shift was opened on; null for shifts opened on the website.';
COMMENT ON COLUMN pos.shifts.closed_by_user_id IS 'The manager or admin who force closed the shift; null when the cashier closed it.';
COMMENT ON COLUMN pos.shifts.closed_by_name IS 'Name of the manager or admin who force closed the shift.';

-- One till device holds one open shift at a time.
CREATE UNIQUE INDEX IF NOT EXISTS shifts_one_open_per_device_idx
  ON pos.shifts (branch_id, device_hash)
  WHERE status = 'open' AND device_hash IS NOT NULL;