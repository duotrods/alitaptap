-- Run after 202609130001_payments.sql. Menu item photos live in a public
-- Supabase Storage bucket; each item stores only its file path. Owners can
-- write files only inside their own store's folder (<store_id>/...).
begin;

alter table public.menu_items add column image_path text
  check (image_path is null or (
    image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-[0-9]+\.jpg$'
    and split_part(image_path, '/', 1) = store_id::text
  ));

-- storage.* only exists on Supabase; skipped elsewhere (e.g. local test databases).
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('menu-images', 'menu-images', true, 524288, array['image/jpeg'])
  on conflict (id) do update set public = true, file_size_limit = 524288, allowed_mime_types = array['image/jpeg'];

  create policy "Staff read their menu images" on storage.objects for select to authenticated
    using (bucket_id = 'menu-images' and (storage.foldername(name))[1] in
      (select store_id::text from public.store_staff where user_id = auth.uid()));
  create policy "Staff upload their menu images" on storage.objects for insert to authenticated
    with check (bucket_id = 'menu-images' and (storage.foldername(name))[1] in
      (select store_id::text from public.store_staff where user_id = auth.uid()));
  create policy "Staff delete their menu images" on storage.objects for delete to authenticated
    using (bucket_id = 'menu-images' and (storage.foldername(name))[1] in
      (select store_id::text from public.store_staff where user_id = auth.uid()));
end $$;

notify pgrst, 'reload schema';
commit;
