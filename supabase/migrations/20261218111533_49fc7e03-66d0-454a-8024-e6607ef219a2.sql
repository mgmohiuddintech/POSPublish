ALTER TABLE pos.companies
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS registration_number text,
  ADD COLUMN IF NOT EXISTS vat_registration_number text,
  ADD COLUMN IF NOT EXISTS vat_registration_name text;