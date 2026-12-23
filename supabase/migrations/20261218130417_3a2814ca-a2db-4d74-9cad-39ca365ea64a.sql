CREATE TABLE pos.payment_platforms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  logo_url text,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
GRANT SELECT ON pos.payment_platforms TO authenticated;
GRANT ALL ON pos.payment_platforms TO service_role;
ALTER TABLE pos.payment_platforms ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Company users read payment platforms" ON pos.payment_platforms FOR SELECT TO authenticated
  USING (pos.is_company_member((SELECT auth.uid()), company_id));
CREATE TRIGGER update_payment_platforms_updated_at BEFORE UPDATE ON pos.payment_platforms
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE pos.retail_payments ADD COLUMN platform_id uuid REFERENCES pos.payment_platforms(id) ON DELETE SET NULL;
CREATE INDEX retail_payments_platform_id_idx ON pos.retail_payments (platform_id);

-- Every company starts with the common delivery platforms, switched off until its admin enables them.
CREATE OR REPLACE FUNCTION pos.add_default_payment_platforms()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pos', 'public'
AS $function$
BEGIN
  INSERT INTO pos.payment_platforms (company_id, name, logo_url, sort_order) VALUES
    (NEW.id, 'Keeta', '/__l5e/assets-v1/2fb1c335-0fb5-4e97-a4dd-6248151ab87c/keeta.png', 1),
    (NEW.id, 'Noon', '/__l5e/assets-v1/fc9fcf22-625d-47fb-bb3c-563e061fb4c2/noon.png', 2),
    (NEW.id, 'HungerStation', '/__l5e/assets-v1/7f3cea58-2800-40e3-93e8-24c887d1bf41/hungerstation.png', 3),
    (NEW.id, 'Jahez', '/__l5e/assets-v1/ffceae90-21cb-4049-b957-a4d05a6294ac/jahez.png', 4)
  ON CONFLICT (company_id, name) DO NOTHING;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION pos.add_default_payment_platforms() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER add_default_payment_platforms AFTER INSERT ON pos.companies
  FOR EACH ROW EXECUTE FUNCTION pos.add_default_payment_platforms();

INSERT INTO pos.payment_platforms (company_id, name, logo_url, sort_order)
SELECT c.id, p.name, p.logo_url, p.sort_order
FROM pos.companies c
CROSS JOIN (VALUES
  ('Keeta', '/__l5e/assets-v1/2fb1c335-0fb5-4e97-a4dd-6248151ab87c/keeta.png', 1),
  ('Noon', '/__l5e/assets-v1/fc9fcf22-625d-47fb-bb3c-563e061fb4c2/noon.png', 2),
  ('HungerStation', '/__l5e/assets-v1/7f3cea58-2800-40e3-93e8-24c887d1bf41/hungerstation.png', 3),
  ('Jahez', '/__l5e/assets-v1/ffceae90-21cb-4049-b957-a4d05a6294ac/jahez.png', 4)
) AS p(name, logo_url, sort_order);