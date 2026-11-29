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

-- Admin-editable package names, prices and descriptions
alter table public.pricing_packages add column if not exists package_name text;
alter table public.pricing_packages add column if not exists description text;
update public.pricing_packages set package_name=case package_key
when 'landing' then 'Landing Page' when 'business' then 'Business Website'
when 'portfolio' then 'Portfolio Website' when 'database' then 'Website with Database'
when 'dashboard' then 'Admin Dashboard' when 'custom' then 'Custom Project' else package_key end
where package_name is null;
update public.pricing_packages set description=case package_key
when 'landing' then 'A simple, mobile-friendly page for a product, service or promotion.'
when 'business' then 'A professional website to present your business, services and contact details.'
when 'portfolio' then 'A personal portfolio to showcase your skills, work and experience.'
when 'database' then 'A website that stores and manages information using a database.'
when 'dashboard' then 'A website with an administration area for managing content or records.'
when 'custom' then 'Special features and larger systems are quoted after discussing the requirements.' else '' end
where description is null;
