DROP POLICY IF EXISTS "company-logos read authenticated" ON storage.objects;

CREATE POLICY "company-logos read own company" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'company-logos'
    AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    AND pos.is_company_member((SELECT auth.uid()), ((storage.foldername(name))[1])::uuid)
  );