DROP POLICY "cashiers read own shifts" ON pos.shifts;
DROP POLICY "company admins read shifts" ON pos.shifts;
CREATE POLICY "own shifts or company admin" ON pos.shifts FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR pos.has_staff_role((SELECT auth.uid()), company_id, 'admin'::staff_role));