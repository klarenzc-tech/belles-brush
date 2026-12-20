-- Belle's Brush curator dashboard setup.
-- Run this once in the Supabase SQL Editor for the project used by /admin.
-- It creates new bb_-prefixed objects and does not alter existing content tables.

begin;

create table public.bb_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.bb_admins enable row level security;
revoke all on public.bb_admins from anon, authenticated;

create function public.bb_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.bb_admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.bb_is_admin() from public;
grant execute on function public.bb_is_admin() to authenticated;

create table public.bb_content (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('artwork', 'journal')),
  title text not null check (length(trim(title)) > 0),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  excerpt text not null default '',
  body text not null default '',
  category text not null default '',
  medium text not null default '',
  dimensions text not null default '',
  tags text[] not null default '{}',
  image_path text,
  image_alt text not null default '',
  featured boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, slug),
  check (
    status <> 'published'
    or (
      published_at is not null
      and length(trim(body)) > 0
      and (kind <> 'artwork' or (image_path is not null and length(trim(image_alt)) > 0))
    )
  )
);

create index bb_content_public_idx
on public.bb_content (kind, status, published_at desc);

alter table public.bb_content enable row level security;
revoke all on public.bb_content from anon, authenticated;
grant select on public.bb_content to anon, authenticated;
grant insert, update on public.bb_content to authenticated;

create policy "bb public published content"
on public.bb_content
for select
to anon, authenticated
using (status = 'published');

create policy "bb admin read all"
on public.bb_content
for select
to authenticated
using ((select public.bb_is_admin()));

create policy "bb admin create"
on public.bb_content
for insert
to authenticated
with check ((select public.bb_is_admin()));

create policy "bb admin update"
on public.bb_content
for update
to authenticated
using ((select public.bb_is_admin()))
with check ((select public.bb_is_admin()));

-- Public web-image bucket. Draft text remains private, but uploaded image URLs
-- are public, so only upload web-approved, non-confidential images.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bb-media',
  'bb-media',
  true,
  6291456,
  array['image/jpeg', 'image/png', 'image/webp']
);

create policy "bb admin upload media"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'bb-media'
  and (select public.bb_is_admin())
);

commit;

-- After creating a verified email/password user in Authentication > Users,
-- run this separately with the exact same email:
--
-- insert into public.bb_admins (user_id)
-- select id from auth.users where email = 'YOUR-CURATOR-EMAIL@example.com'
-- on conflict do nothing;
--
-- select user_id from public.bb_admins;
