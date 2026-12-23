DROP POLICY "Company users read customers" ON pos.customers;
CREATE POLICY "Company admins read customers" ON pos.customers FOR SELECT TO authenticated
  USING (pos.has_staff_role((SELECT auth.uid()), company_id, 'admin'::public.staff_role));