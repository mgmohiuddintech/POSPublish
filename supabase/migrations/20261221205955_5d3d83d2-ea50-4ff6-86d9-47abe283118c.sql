ALTER TABLE pos.shifts
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz,
  ADD COLUMN IF NOT EXISTS blocked_user_name text;
COMMENT ON COLUMN pos.shifts.blocked_at IS 'When another cashier was first refused on this till device because this shift was still open; a shift is force closed only after that.';
COMMENT ON COLUMN pos.shifts.blocked_user_name IS 'The cashier who was refused on the device while this shift was open.';