ALTER TABLE pos.system_branding
  ADD COLUMN IF NOT EXISTS app_primary_color text,
  ADD COLUMN IF NOT EXISTS app_shade_color text;

ALTER TABLE pos.system_branding
  ADD CONSTRAINT system_branding_app_primary_color_hex CHECK (app_primary_color IS NULL OR app_primary_color ~ '^#[0-9a-f]{6}$'),
  ADD CONSTRAINT system_branding_app_shade_color_hex CHECK (app_shade_color IS NULL OR app_shade_color ~ '^#[0-9a-f]{6}$');