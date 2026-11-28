-- MESHACK WEB DESIGN: secure admin read access
-- Run this in Supabase SQL Editor. Then sign up/sign in through dashboard.html
-- and add your own auth user UUID to the admins table using the SQL below.

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;
-- No public access to admins table (admin identity is checked by policy expressions).
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;

create or replace function public.is_site_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.admins where user_id = auth.uid()); $$;
revoke all on function public.is_site_admin() from public;
grant execute on function public.is_site_admin() to authenticated;

alter table public.messages enable row level security;
alter table public.subscribers enable row level security;
drop policy if exists "admin read messages" on public.messages;
create policy "admin read messages" on public.messages for select to authenticated using (public.is_site_admin());
drop policy if exists "admin read subscribers" on public.subscribers;
create policy "admin read subscribers" on public.subscribers for select to authenticated using (public.is_site_admin());

-- IMPORTANT: keep existing public INSERT policies for website forms.
-- After you register/sign in once at dashboard.html, get the user UUID from
-- Supabase Authentication > Users, then run (replace UUID):
-- insert into public.admins(user_id) values ('YOUR-AUTH-USER-UUID');


-- Enable admin-only deletion from the dashboard (run this in Supabase SQL Editor)
drop policy if exists "admin delete messages" on public.messages;
create policy "admin delete messages" on public.messages for delete to authenticated using (public.is_site_admin());
drop policy if exists "admin delete subscribers" on public.subscribers;
create policy "admin delete subscribers" on public.subscribers for delete to authenticated using (public.is_site_admin());
