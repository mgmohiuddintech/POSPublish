CREATE POLICY "cashiers read own shifts" ON pos.shifts FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE POLICY "company admins read shifts" ON pos.shifts FOR SELECT TO authenticated
  USING (pos.has_staff_role((SELECT auth.uid()), company_id, 'admin'::staff_role));
GRANT SELECT ON pos.shifts TO authenticated;