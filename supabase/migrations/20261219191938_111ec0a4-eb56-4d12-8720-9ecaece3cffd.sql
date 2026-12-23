CREATE POLICY "company admins read devices" ON pos.devices
  FOR SELECT TO authenticated
  USING (pos.has_staff_role(auth.uid(), company_id, 'admin'::public.staff_role));