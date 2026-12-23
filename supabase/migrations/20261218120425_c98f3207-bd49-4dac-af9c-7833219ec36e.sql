CREATE TABLE pos.branch_settings (
  branch_id uuid PRIMARY KEY REFERENCES pos.branches(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX branch_settings_company_id_idx ON pos.branch_settings (company_id);

GRANT SELECT ON pos.branch_settings TO authenticated;
GRANT ALL ON pos.branch_settings TO service_role;

ALTER TABLE pos.branch_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read settings of branches they can open"
  ON pos.branch_settings FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM pos.branches b WHERE b.id = branch_settings.branch_id));

CREATE TRIGGER update_branch_settings_updated_at
  BEFORE UPDATE ON pos.branch_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();