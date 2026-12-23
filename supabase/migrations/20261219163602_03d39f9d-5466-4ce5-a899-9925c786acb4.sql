DROP POLICY IF EXISTS "company-logos read own company" ON storage.objects;
DROP POLICY IF EXISTS "product-images read own company" ON storage.objects;

CREATE POLICY "company-logos read own company" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'company-logos'
    AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    AND pos.is_company_member((SELECT auth.uid()), ((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY "product-images read own company" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    AND pos.is_company_member((SELECT auth.uid()), ((storage.foldername(name))[1])::uuid)
  );