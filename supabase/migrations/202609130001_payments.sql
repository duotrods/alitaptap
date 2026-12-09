-- Run after 202609120001_orders.sql. Staff-confirmed QR payments: a café can
-- publish its own GCash / QR Ph image; a guest pays in their banking app and
-- enters the receipt's reference number; staff confirm it. The same
-- payment_status field can later be set by a payment-gateway webhook instead.
begin;

-- The QR is a small PNG/JPEG/WebP data URL (the dashboard resizes it). SVG is
-- deliberately excluded so the image can never carry script.
alter table public.stores add column payment_qr text
  check (payment_qr is null or (
    payment_qr ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' and length(payment_qr) <= 400000
  ));

alter table public.orders
  add column payment_method text not null default 'counter' check (payment_method in ('counter', 'qr')),
  add column payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'pending', 'paid')),
  add column payment_ref text check (payment_ref is null or length(payment_ref) between 8 and 40);

-- A receipt can only be used once per café, so a reference cannot be replayed.
create unique index orders_store_payment_ref_idx on public.orders (store_id, payment_ref)
  where payment_ref is not null;

grant update (payment_status) on public.orders to authenticated;

-- Replace the 3-argument version; existing 3-argument calls still work through the defaults.
drop function public.place_order(text, text, jsonb);

create function public.place_order(
  store_slug text, table_code text, order_lines jsonb,
  payment_method text default 'counter', payment_ref text default null
)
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
  clean_ref text := null;
begin
  select * into the_store from public.stores where slug = store_slug and active;
  if not found then raise exception 'Store not found'; end if;

  select * into the_table from public.tables
  where store_id = the_store.id and code = table_code and active;
  if not found then raise exception 'Table not found'; end if;

  if payment_method not in ('counter', 'qr') then
    raise exception 'Unknown payment method';
  end if;
  if payment_method = 'qr' then
    if the_store.payment_qr is null then raise exception 'This store does not accept QR payments'; end if;
    clean_ref := upper(regexp_replace(coalesce(payment_ref, ''), '\s', '', 'g'));
    if length(clean_ref) not between 8 and 40 then
      raise exception 'Enter the full reference number from your payment receipt';
    end if;
  end if;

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

  if clean_ref is not null and exists (
    select 1 from public.orders where store_id = the_store.id and orders.payment_ref = clean_ref
  ) then
    raise exception 'That reference number was already used';
  end if;

  insert into public.orders (store_id, table_id, table_label, total, payment_method, payment_status, payment_ref)
  values (the_store.id, the_table.id, the_table.label, order_total, payment_method,
          case when payment_method = 'qr' then 'pending' else 'unpaid' end, clean_ref)
  returning id into new_order_id;

  insert into public.order_items (order_id, menu_item_id, name, price, quantity)
  select new_order_id, m.id, m.name, m.price, l.quantity
  from jsonb_to_recordset(lines) as l(id uuid, quantity integer)
  join public.menu_items m on m.id = l.id;

  return new_order_id;
end;
$$;

revoke all on function public.place_order(text, text, jsonb, text, text) from public;
grant execute on function public.place_order(text, text, jsonb, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
