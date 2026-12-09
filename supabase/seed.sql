-- Run after the migration. Safe to rerun: existing records are not overwritten.
begin;

insert into public.stores (slug, name, description)
values ('alitaptap', 'AliTapTap', 'Local coffee, familiar comfort.')
on conflict (slug) do nothing;

insert into public.tables (store_id, code, label)
select stores.id, sample.code, sample.label
from public.stores
cross join (values ('T01', 'Table 01'), ('T02', 'Table 02'), ('T03', 'Table 03'))
  as sample(code, label)
where stores.slug = 'alitaptap'
on conflict (store_id, code) do nothing;

insert into public.categories (store_id, name, sort_order)
select stores.id, sample.name, sample.sort_order
from public.stores
cross join (values ('Coffee Classics', 1), ('Iced Coffee', 2), ('Tea & Non-Coffee', 3), ('Pastries & Snacks', 4))
  as sample(name, sort_order)
where stores.slug = 'alitaptap'
on conflict (store_id, name) do nothing;

insert into public.menu_items
  (id, store_id, category_id, name, description, price, color, emoji, popular, sort_order)
select sample.id::uuid, stores.id, categories.id, sample.name, sample.description,
  sample.price, sample.color, sample.emoji, sample.popular, sample.sort_order
from (values
  ('10000000-0000-4000-8000-000000000001', 'Coffee Classics', 'Espresso', '', 3, '#c98755', '☕', false, 1),
  ('10000000-0000-4000-8000-000000000002', 'Coffee Classics', 'Americano', '', 3.5, '#c98755', '☕', false, 2),
  ('10000000-0000-4000-8000-000000000003', 'Coffee Classics', 'Cappuccino', '', 4.5, '#c98755', '☕', true, 3),
  ('10000000-0000-4000-8000-000000000004', 'Coffee Classics', 'Flat White', '', 4.5, '#c98755', '☕', false, 4),
  ('10000000-0000-4000-8000-000000000005', 'Coffee Classics', 'Mocha', '', 5.5, '#c98755', '🍫', false, 5),
  ('10000000-0000-4000-8000-000000000006', 'Iced Coffee', 'Iced Americano', '', 4, '#9c765a', '🧊', false, 6),
  ('10000000-0000-4000-8000-000000000007', 'Iced Coffee', 'Iced Latte', '', 5, '#9c765a', '🥛', true, 7),
  ('10000000-0000-4000-8000-000000000008', 'Iced Coffee', 'Iced Mocha', '', 5.5, '#9c765a', '🍫', false, 8),
  ('10000000-0000-4000-8000-000000000009', 'Iced Coffee', 'Caramel Macchiato', '', 5.5, '#9c765a', '🍮', false, 9),
  ('10000000-0000-4000-8000-000000000010', 'Iced Coffee', 'Cold Brew', '', 4.5, '#9c765a', '🧊', false, 10),
  ('10000000-0000-4000-8000-000000000011', 'Tea & Non-Coffee', 'Thai Tea', '', 4.5, '#765447', '🧋', false, 11),
  ('10000000-0000-4000-8000-000000000012', 'Tea & Non-Coffee', 'Chai Tea', '', 4.5, '#765447', '🍵', false, 12),
  ('10000000-0000-4000-8000-000000000013', 'Tea & Non-Coffee', 'Matcha Latte', '', 5.5, '#765447', '🍵', false, 13),
  ('10000000-0000-4000-8000-000000000014', 'Tea & Non-Coffee', 'Hot Chocolate', '', 4.5, '#765447', '🍫', false, 14),
  ('10000000-0000-4000-8000-000000000015', 'Tea & Non-Coffee', 'Herbal Tea', '', 3.5, '#765447', '🌿', false, 15),
  ('10000000-0000-4000-8000-000000000016', 'Pastries & Snacks', 'Croissant', '', 3.5, '#a9b95f', '🥐', true, 16),
  ('10000000-0000-4000-8000-000000000017', 'Pastries & Snacks', 'Blueberry Muffin', '', 3, '#a9b95f', '🧁', false, 17),
  ('10000000-0000-4000-8000-000000000018', 'Pastries & Snacks', 'Chocolate Cookie', '', 2.5, '#a9b95f', '🍪', false, 18),
  ('10000000-0000-4000-8000-000000000019', 'Pastries & Snacks', 'Avocado Toast', '', 6.5, '#a9b95f', '🥑', false, 19)
) as sample(id, category, name, description, price, color, emoji, popular, sort_order)
join public.stores on stores.slug = 'alitaptap'
join public.categories on categories.store_id = stores.id and categories.name = sample.category
on conflict (id) do nothing;

commit;
