
create table pos.price_lists (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references pos.companies(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index price_lists_one_default_idx on pos.price_lists (company_id) where is_default;
create unique index price_lists_name_idx on pos.price_lists (company_id, lower(name));

create table pos.price_list_items (
  price_list_id uuid not null references pos.price_lists(id) on delete cascade,
  product_id uuid not null references pos.products(id) on delete cascade,
  company_id uuid not null references pos.companies(id) on delete cascade,
  price numeric not null check (price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (price_list_id, product_id)
);
create index price_list_items_product_idx on pos.price_list_items (product_id);
create index price_list_items_company_idx on pos.price_list_items (company_id);

create table pos.branch_price_lists (
  branch_id uuid primary key references pos.branches(id) on delete cascade,
  company_id uuid not null references pos.companies(id) on delete cascade,
  price_list_id uuid not null references pos.price_lists(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index branch_price_lists_list_idx on pos.branch_price_lists (price_list_id);
create index branch_price_lists_company_idx on pos.branch_price_lists (company_id);

grant select on pos.price_lists, pos.price_list_items, pos.branch_price_lists to authenticated;
grant all on pos.price_lists, pos.price_list_items, pos.branch_price_lists to service_role;

alter table pos.price_lists enable row level security;
alter table pos.price_list_items enable row level security;
alter table pos.branch_price_lists enable row level security;

create policy "Company users read price lists" on pos.price_lists for select to authenticated
  using (pos.is_company_member((select auth.uid()), company_id));
create policy "Company users read price list items" on pos.price_list_items for select to authenticated
  using (pos.is_company_member((select auth.uid()), company_id));
create policy "Company users read branch price lists" on pos.branch_price_lists for select to authenticated
  using (pos.is_company_member((select auth.uid()), company_id));

create trigger update_price_lists_updated_at before update on pos.price_lists
  for each row execute function public.update_updated_at_column();
create trigger update_price_list_items_updated_at before update on pos.price_list_items
  for each row execute function public.update_updated_at_column();
create trigger update_branch_price_lists_updated_at before update on pos.branch_price_lists
  for each row execute function public.update_updated_at_column();

-- The Default Price List stays: no delete while its company exists, no rename, never turned into an ordinary list.
create function pos.guard_default_price_list() returns trigger
language plpgsql set search_path to 'pos', 'public' as $$
begin
  if tg_op = 'DELETE' then
    if old.is_default and exists (select 1 from pos.companies c where c.id = old.company_id) then
      raise exception 'default_price_list';
    end if;
    return old;
  end if;
  if old.is_default and (not new.is_default or new.name <> old.name or new.company_id <> old.company_id) then
    raise exception 'default_price_list';
  end if;
  if not old.is_default and new.is_default then raise exception 'default_price_list'; end if;
  return new;
end $$;
create trigger guard_default_price_list before update or delete on pos.price_lists
  for each row execute function pos.guard_default_price_list();

-- A price belongs to an item of the same company as its list.
create function pos.check_price_list_item() returns trigger
language plpgsql set search_path to 'pos', 'public' as $$
begin
  if not exists (select 1 from pos.price_lists l where l.id = new.price_list_id and l.company_id = new.company_id)
     or not exists (select 1 from pos.products p where p.id = new.product_id and p.company_id = new.company_id) then
    raise exception 'forbidden';
  end if;
  return new;
end $$;
create trigger check_price_list_item before insert or update on pos.price_list_items
  for each row execute function pos.check_price_list_item();

-- A branch's Primary Price List is one of its own company's lists, never the Default one.
create function pos.check_branch_price_list() returns trigger
language plpgsql set search_path to 'pos', 'public' as $$
begin
  if not exists (select 1 from pos.branches b where b.id = new.branch_id and b.company_id = new.company_id)
     or not exists (select 1 from pos.price_lists l where l.id = new.price_list_id and l.company_id = new.company_id and not l.is_default) then
    raise exception 'forbidden';
  end if;
  return new;
end $$;
create trigger check_branch_price_list before insert or update on pos.branch_price_lists
  for each row execute function pos.check_branch_price_list();

create function pos.default_price_list_id(p_company_id uuid) returns uuid
language plpgsql security definer set search_path to 'pos', 'public' as $$
declare v uuid;
begin
  select id into v from pos.price_lists where company_id = p_company_id and is_default;
  if v is null then
    insert into pos.price_lists (company_id, name, is_default) values (p_company_id, 'Default Price List', true)
    on conflict do nothing returning id into v;
    if v is null then select id into v from pos.price_lists where company_id = p_company_id and is_default; end if;
  end if;
  return v;
end $$;

create function pos.add_default_price_list() returns trigger
language plpgsql security definer set search_path to 'pos', 'public' as $$
begin
  perform pos.default_price_list_id(new.id);
  return new;
end $$;
create trigger add_default_price_list after insert on pos.companies
  for each row execute function pos.add_default_price_list();

-- Every item is in the Default Price List at its own price, kept in step by the database.
create function pos.sync_default_price() returns trigger
language plpgsql security definer set search_path to 'pos', 'public' as $$
begin
  insert into pos.price_list_items (price_list_id, product_id, company_id, price)
  values (pos.default_price_list_id(new.company_id), new.id, new.company_id, new.price)
  on conflict (price_list_id, product_id) do update set price = excluded.price;
  return new;
end $$;
create trigger sync_default_price_insert after insert on pos.products
  for each row execute function pos.sync_default_price();
create trigger sync_default_price_update after update of price on pos.products
  for each row when (old.price is distinct from new.price) execute function pos.sync_default_price();

insert into pos.price_lists (company_id, name, is_default)
select c.id, 'Default Price List', true from pos.companies c;
insert into pos.price_list_items (price_list_id, product_id, company_id, price)
select l.id, p.id, p.company_id, p.price
  from pos.products p join pos.price_lists l on l.company_id = p.company_id and l.is_default;

-- Choose all, a group, or one item: each is added at its Default price; items already in the list keep their price.
create function pos.price_list_add_items(p_company_id uuid, p_list_id uuid, p_group_id uuid, p_product_id uuid)
returns integer language plpgsql security definer set search_path to 'pos', 'public' as $$
declare n integer;
begin
  if not exists (select 1 from pos.price_lists where id = p_list_id and company_id = p_company_id and not is_default) then
    raise exception 'forbidden';
  end if;
  insert into pos.price_list_items (price_list_id, product_id, company_id, price)
  select p_list_id, p.id, p.company_id, p.price
    from pos.products p
   where p.company_id = p_company_id and p.active
     and (p_group_id is null or p.group_id = p_group_id)
     and (p_product_id is null or p.id = p_product_id)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- One page of a price list for the admin screen, with the size of the whole match.
create function pos.price_list_page(p_company_id uuid, p_list_id uuid, p_search text, p_group_id uuid, p_limit integer)
returns table (product_id uuid, name text, code text, group_name text, default_price numeric, price numeric, total bigint)
language sql stable security definer set search_path to 'pos', 'public' as $$
  select p.id, p.name, coalesce(nullif(p.code, ''), p.barcode, ''), g.name, p.price, i.price, count(*) over ()
    from pos.price_list_items i
    join pos.price_lists l on l.id = i.price_list_id and l.company_id = p_company_id
    join pos.products p on p.id = i.product_id
    join pos.product_groups g on g.id = p.group_id
   where i.price_list_id = p_list_id
     and (p_group_id is null or p.group_id = p_group_id)
     and (coalesce(p_search, '') = ''
       or p.name ilike '%' || p_search || '%' or p.name_ar ilike '%' || p_search || '%'
       or p.code ilike p_search || '%' or p.barcode ilike p_search || '%'
       or p.international_code ilike p_search || '%')
   order by p.name, p.id
   limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

create function pos.price_list_counts(p_company_id uuid)
returns table (price_list_id uuid, items bigint)
language sql stable security definer set search_path to 'pos', 'public' as $$
  select l.id, count(i.product_id) from pos.price_lists l
    left join pos.price_list_items i on i.price_list_id = l.id
   where l.company_id = p_company_id group by l.id
$$;

revoke all on function pos.price_list_add_items(uuid, uuid, uuid, uuid), pos.price_list_page(uuid, uuid, text, uuid, integer),
  pos.price_list_counts(uuid), pos.default_price_list_id(uuid) from public, anon, authenticated;
grant execute on function pos.price_list_add_items(uuid, uuid, uuid, uuid), pos.price_list_page(uuid, uuid, text, uuid, integer),
  pos.price_list_counts(uuid), pos.default_price_list_id(uuid) to service_role;

CREATE OR REPLACE FUNCTION pos.system_delete_master_data(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pos', 'public'
AS $function$
DECLARE
  v jsonb := '{}'::jsonb;
  n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pos.companies c WHERE c.id = p_company_id) THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  DELETE FROM pos.held_orders WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('held_orders', n);
  DELETE FROM pos.stock_transactions WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('stock_transactions', n);
  DELETE FROM pos.promotions WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('offers', n);
  DELETE FROM pos.discount_options WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('discounts', n);
  DELETE FROM pos.price_lists WHERE company_id = p_company_id AND NOT is_default;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('price_lists', n);
  DELETE FROM pos.products WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('items', n);
  DELETE FROM pos.product_groups WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('groups', n);
  DELETE FROM pos.dining_tables WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('tables', n);
  DELETE FROM pos.customers WHERE company_id = p_company_id;
  GET DIAGNOSTICS n = ROW_COUNT; v := v || jsonb_build_object('customers', n);
  RETURN v;
END;
$function$;
