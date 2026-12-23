-- Moves one manager or cashier from a company to another, in one step.
create or replace function pos.move_user_to_company(
  p_actor uuid,
  p_user_id uuid,
  p_from uuid,
  p_to uuid,
  p_branch_ids uuid[]
) returns void
language plpgsql
security definer
set search_path = pos, public
as $$
declare
  v_role pos.user_companies.role%type;
  v_branches uuid[] := coalesce(p_branch_ids, '{}');
begin
  if p_from = p_to then raise exception 'forbidden'; end if;
  if exists (select 1 from pos.user_roles where user_id = p_user_id and role = 'admin') then
    raise exception 'forbidden';
  end if;

  select role into v_role from pos.user_companies
   where user_id = p_user_id and company_id = p_from
   for update;
  if not found then raise exception 'forbidden'; end if;
  -- Which companies an admin handles is the system admin's choice, never a move.
  if v_role::text = 'admin' then raise exception 'forbidden'; end if;

  if exists (select 1 from pos.user_companies where user_id = p_user_id and company_id = p_to) then
    raise exception 'already_member';
  end if;

  if exists (
    select 1 from pos.shifts
     where company_id = p_from
       and ((user_id = p_user_id and (status = 'open' or handover_status = 'pending'))
         or (handover_user_id = p_user_id and handover_status = 'pending'))
  ) then
    raise exception 'user_shift_open';
  end if;

  if exists (select 1 from pos.held_orders where company_id = p_from and held_by = p_user_id) then
    raise exception 'user_held_orders';
  end if;

  if exists (
    select 1 from unnest(v_branches) as wanted(id)
     where not exists (select 1 from pos.branches b where b.id = wanted.id and b.company_id = p_to)
  ) then
    raise exception 'forbidden';
  end if;

  delete from pos.user_branches where user_id = p_user_id and company_id = p_from;
  update pos.user_companies set company_id = p_to, updated_at = now()
   where user_id = p_user_id and company_id = p_from;
  insert into pos.user_branches (user_id, branch_id, company_id)
  select distinct p_user_id, wanted.id, p_to from unnest(v_branches) as wanted(id);

  insert into pos.system_audit (user_id, action, company_id, details)
  values (p_actor, 'move_user', p_to, jsonb_build_object('user_id', p_user_id, 'from', p_from, 'to', p_to));
end;
$$;

-- The system admin chooses the companies an admin handles.
create or replace function pos.set_admin_companies(
  p_actor uuid,
  p_user_id uuid,
  p_company_ids uuid[]
) returns void
language plpgsql
security definer
set search_path = pos, public
as $$
declare
  v_wanted uuid[] := coalesce(p_company_ids, '{}');
begin
  if coalesce(array_length(v_wanted, 1), 0) = 0 then raise exception 'no_company'; end if;
  if exists (select 1 from pos.user_roles where user_id = p_user_id and role = 'admin') then
    raise exception 'forbidden';
  end if;
  -- Only someone who already is a company's admin; this never turns a cashier into one.
  perform 1 from pos.user_companies where user_id = p_user_id and role::text = 'admin' for update;
  if not found then raise exception 'forbidden'; end if;
  if exists (
    select 1 from unnest(v_wanted) as wanted(id)
     where not exists (select 1 from pos.companies c where c.id = wanted.id)
  ) then
    raise exception 'forbidden';
  end if;

  if exists (
    select 1 from pos.user_companies uc
      join pos.shifts s on s.company_id = uc.company_id and s.user_id = uc.user_id
     where uc.user_id = p_user_id and uc.role::text = 'admin'
       and uc.company_id <> all (v_wanted)
       and (s.status = 'open' or s.handover_status = 'pending')
  ) then
    raise exception 'user_shift_open';
  end if;

  delete from pos.user_branches
   where user_id = p_user_id
     and (company_id = any (v_wanted)
       or company_id in (select company_id from pos.user_companies
                          where user_id = p_user_id and role::text = 'admin' and company_id <> all (v_wanted)));
  delete from pos.user_companies
   where user_id = p_user_id and role::text = 'admin' and company_id <> all (v_wanted);

  insert into pos.user_companies (user_id, company_id, role)
  select p_user_id, wanted.id, 'admin' from (select distinct id from unnest(v_wanted) as w(id)) wanted
  on conflict (user_id, company_id)
  do update set role = 'admin', hidden_screens = '{}', extra_screens = '{}', updated_at = now();

  insert into pos.system_audit (user_id, action, company_id, details)
  values (p_actor, 'set_admin_companies', null, jsonb_build_object('user_id', p_user_id, 'companies', to_jsonb(v_wanted)));
end;
$$;

revoke all on function pos.move_user_to_company(uuid, uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function pos.set_admin_companies(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function pos.move_user_to_company(uuid, uuid, uuid, uuid, uuid[]) to service_role;
grant execute on function pos.set_admin_companies(uuid, uuid, uuid[]) to service_role;