-- Run this SQL in Supabase SQL Editor to enable admin-managed website pricing.
create table if not exists public.pricing_packages (
  package_key text primary key,
  price_text text not null,
  updated_at timestamptz default now()
);
alter table public.pricing_packages enable row level security;
grant select on public.pricing_packages to anon, authenticated;
grant insert, update, delete on public.pricing_packages to authenticated;
drop policy if exists "public read prices" on public.pricing_packages;
create policy "public read prices" on public.pricing_packages for select to anon, authenticated using (true);
drop policy if exists "admin update prices" on public.pricing_packages;
create policy "admin update prices" on public.pricing_packages for all to authenticated using (public.is_site_admin()) with check (public.is_site_admin());
insert into public.pricing_packages(package_key,price_text) values
 ('landing','From TSh 50,000'),('business','From TSh 100,000'),('portfolio','From TSh 70,000'),
 ('database','From TSh 150,000'),('dashboard','From TSh 200,000'),('custom','Price by agreement')
on conflict(package_key) do nothing;
