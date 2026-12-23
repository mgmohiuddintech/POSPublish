CREATE OR REPLACE FUNCTION public.has_staff_role(_user_id uuid, _company_id uuid, _role public.staff_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_companies uc
    JOIN public.profiles p ON p.id = uc.user_id
    WHERE uc.user_id = _user_id
      AND uc.company_id = _company_id
      AND uc.role = _role
      AND uc.active
      AND p.active
  );
$$;

CREATE POLICY "Reject browser access to license keys" ON public.license_keys
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "Reject browser access to staff cards" ON public.staff_cards
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY "Users can read their own profile" ON public.profiles;
CREATE POLICY "Users can read their own profile" ON public.profiles
  FOR SELECT TO authenticated USING ((select auth.uid()) = id);
DROP POLICY "Users can update their own basic profile" ON public.profiles;
CREATE POLICY "Users can update their own basic profile" ON public.profiles
  FOR UPDATE TO authenticated USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);

DROP POLICY "Members can read their active companies" ON public.companies;
CREATE POLICY "Members can read their active companies" ON public.companies
  FOR SELECT TO authenticated USING (active AND public.is_company_member((select auth.uid()), id));
DROP POLICY "Members can read branches of their companies" ON public.branches;
CREATE POLICY "Members can read branches of their companies" ON public.branches
  FOR SELECT TO authenticated USING (active AND public.is_company_member((select auth.uid()), company_id));
DROP POLICY "Users can read their own company memberships" ON public.user_companies;
CREATE POLICY "Users can read their own company memberships" ON public.user_companies
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
DROP POLICY "Users can read their own global roles" ON public.user_roles;
CREATE POLICY "Users can read their own global roles" ON public.user_roles
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);