-- Run after 202609100001_store_accounts.sql. Makes store creation invite-only:
-- platform admins mint single-use codes, and create_store() consumes one.
-- Both new tables have RLS on and no client grants; every access goes through
-- the security-definer functions below, which check the caller themselves.
--
-- Make yourself the first admin (SQL editor, after signing up):
--   insert into public.platform_admins (user_id)
--   select id from auth.users where email = 'you@example.com';
begin;

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.invite_codes (
  code text primary key check (code ~ '^[0-9A-F]{4}(-[0-9A-F]{4}){2}$'),
  note text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  store_id uuid references public.stores(id) on delete set null
);

alter table public.platform_admins enable row level security;
alter table public.invite_codes enable row level security;
revoke all on public.platform_admins, public.invite_codes from public, anon, authenticated;
grant all on public.platform_admins, public.invite_codes to service_role;

create function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

create function public.admin_create_invite(invite_note text default '')
returns public.invite_codes
language plpgsql
security definer
set search_path = public
as $$
declare
  raw text := upper(replace(gen_random_uuid()::text, '-', ''));
  new_invite public.invite_codes;
begin
  if not public.is_platform_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  insert into public.invite_codes (code, note, created_by)
  values (substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4),
          left(trim(coalesce(invite_note, '')), 120), auth.uid())
  returning * into new_invite;

  return new_invite;
end;
$$;

create function public.admin_list_invites()
returns setof public.invite_codes
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return query select * from public.invite_codes order by created_at desc limit 200;
end;
$$;

create function public.admin_revoke_invite(invite_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  delete from public.invite_codes where code = upper(trim(invite_code)) and used_at is null;
end;
$$;

-- Lets the signup form reject a bad code early. Does not consume it; the
-- real check happens again inside create_store().
create function public.check_invite_code(invite_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.invite_codes
    where code = upper(trim(invite_code)) and used_at is null and expires_at > now()
  )
$$;

-- Replace the open 2-argument version so it cannot be called without a code.
drop function public.create_store(text, text);

create function public.create_store(store_name text, store_slug text, invite_code text)
returns public.stores
language plpgsql
security definer
set search_path = public
as $$
declare
  new_store public.stores;
  used_code text;
begin
  if auth.uid() is null then
    raise exception 'Must be signed in to create a store';
  end if;

  if length(trim(store_name)) = 0 then
    raise exception 'Store name is required';
  end if;

  if store_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Store link must be lowercase letters, numbers, and hyphens';
  end if;

  -- Atomic single use: two simultaneous requests cannot both claim one code,
  -- and any later failure (e.g. a taken slug) rolls the claim back.
  update public.invite_codes
  set used_by = auth.uid(), used_at = now()
  where code = upper(trim(invite_code)) and used_at is null and expires_at > now()
  returning code into used_code;

  if used_code is null then
    raise exception 'Invalid, used, or expired invitation code';
  end if;

  insert into public.stores (name, slug)
  values (trim(store_name), store_slug)
  returning * into new_store;

  insert into public.store_staff (store_id, user_id, role)
  values (new_store.id, auth.uid(), 'owner');

  update public.invite_codes set store_id = new_store.id where code = used_code;

  return new_store;
end;
$$;

revoke all on function
  public.is_platform_admin(), public.admin_create_invite(text), public.admin_list_invites(),
  public.admin_revoke_invite(text), public.check_invite_code(text), public.create_store(text, text, text)
  from public;
grant execute on function public.is_platform_admin(), public.admin_create_invite(text),
  public.admin_list_invites(), public.admin_revoke_invite(text) to authenticated;
grant execute on function public.check_invite_code(text), public.create_store(text, text, text)
  to anon, authenticated;

notify pgrst, 'reload schema';
commit;
