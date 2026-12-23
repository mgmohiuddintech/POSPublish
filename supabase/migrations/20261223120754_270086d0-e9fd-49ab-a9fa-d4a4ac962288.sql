CREATE TABLE pos.purchase_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES pos.purchases(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES pos.companies(id) ON DELETE CASCADE,
  path text NOT NULL UNIQUE,
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 120),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_attachments_purchase_idx ON pos.purchase_attachments (purchase_id, created_at);
GRANT ALL ON pos.purchase_attachments TO service_role;
ALTER TABLE pos.purchase_attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No direct access to purchase attachments" ON pos.purchase_attachments FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);