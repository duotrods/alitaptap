-- Run after 202609110001_invite_codes.sql. Customer orders: guests place an
-- order for a table through place_order(); only the store's staff can read
-- or advance it. Prices are always taken from menu_items, never from the caller.
begin;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  table_id uuid references public.tables(id) on delete set null,
  table_label text not null,
  status text not null default 'new' check (status in ('new', 'preparing', 'ready', 'completed')),
  total numeric(10,2) not null check (total >= 0),
  created_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  name text not null,
  price numeric(10,2) not null check (price >= 0),
  quantity integer not null check (quantity between 1 and 20)
);

create index orders_store_created_idx on public.orders (store_id, created_at desc);
create index order_items_order_idx on public.order_items (order_id);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
revoke all on public.orders, public.order_items from public, anon, authenticated;
grant all on public.orders, public.order_items to service_role;
grant select on public.orders, public.order_items to authenticated;
grant update (status) on public.orders to authenticated;

create policy "Staff read their orders" on public.orders
  for select to authenticated
  using (store_id in (select store_id from public.store_staff where user_id = auth.uid()));

create policy "Staff update their orders" on public.orders
  for update to authenticated
  using (store_id in (select store_id from public.store_staff where user_id = auth.uid()))
  with check (store_id in (select store_id from public.store_staff where user_id = auth.uid()));

create policy "Staff read their order items" on public.order_items
  for select to authenticated
  using (order_id in (select id from public.orders));

create function public.place_order(store_slug text, table_code text, order_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  the_store public.stores;
  the_table public.tables;
  new_order_id uuid;
  lines jsonb;
  line_count integer;
  matched_count integer;
  order_total numeric(10,2);
begin
  select * into the_store from public.stores where slug = store_slug and active;
  if not found then raise exception 'Store not found'; end if;

  select * into the_table from public.tables
  where store_id = the_store.id and code = table_code and active;
  if not found then raise exception 'Table not found'; end if;

  if jsonb_typeof(order_lines) is distinct from 'array'
     or jsonb_array_length(order_lines) not between 1 and 30 then
    raise exception 'Add between 1 and 30 items to your order';
  end if;

  -- Collapse duplicate lines so the same item cannot be counted twice.
  select jsonb_agg(jsonb_build_object('id', id, 'quantity', quantity)) into lines
  from (
    select (line->>'id')::uuid as id, sum((line->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(order_lines) as line
    group by 1
  ) merged;

  select count(*) into line_count from jsonb_to_recordset(lines) as l(id uuid, quantity integer);
  if exists (select 1 from jsonb_to_recordset(lines) as l(id uuid, quantity integer) where l.quantity not between 1 and 20) then
    raise exception 'Each item must be between 1 and 20';
  end if;

  select count(*), sum(m.price * l.quantity) into matched_count, order_total
  from jsonb_to_recordset(lines) as l(id uuid, quantity integer)
  join public.menu_items m on m.id = l.id and m.store_id = the_store.id and m.available;
  if matched_count <> line_count then
    raise exception 'Some items are no longer available';
  end if;

  -- Light abuse guard: a table cannot pile up unattended orders.
  if (select count(*) from public.orders where table_id = the_table.id and status = 'new') >= 10 then
    raise exception 'Too many pending orders for this table. Please ask a staff member.';
  end if;

  insert into public.orders (store_id, table_id, table_label, total)
  values (the_store.id, the_table.id, the_table.label, order_total)
  returning id into new_order_id;

  insert into public.order_items (order_id, menu_item_id, name, price, quantity)
  select new_order_id, m.id, m.name, m.price, l.quantity
  from jsonb_to_recordset(lines) as l(id uuid, quantity integer)
  join public.menu_items m on m.id = l.id;

  return new_order_id;
end;
$$;

revoke all on function public.place_order(text, text, jsonb) from public;
grant execute on function public.place_order(text, text, jsonb) to anon, authenticated;

-- Let the dashboard receive new and updated orders live (RLS still applies).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
