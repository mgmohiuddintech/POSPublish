ALTER POLICY "company admins read devices" ON pos.devices
  USING (pos.has_staff_role((select auth.uid()), company_id, 'admin'::public.staff_role));