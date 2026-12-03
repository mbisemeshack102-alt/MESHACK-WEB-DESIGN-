-- MESHACK WEB DESIGN: admin-managed public pricing
create table if not exists public.service_prices (
 id uuid primary key default gen_random_uuid(),
 service_name text not null,
 description text not null default '',
 price numeric(14,2) not null default 0 check (price >= 0),
 currency text not null default 'USD' check (currency in ('USD','TZS')),
 active boolean not null default true,
 sort_order integer not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.service_prices enable row level security;
revoke all on table public.service_prices from anon, authenticated;
insert into public.service_prices(service_name,description,price,currency,sort_order)
select v.service_name,v.description,v.price,'USD',v.sort_order
from (values
 ('Landing Page','A simple, mobile-friendly page for a product, service or promotion.',13::numeric,1),
 ('Business Website','A professional website to present your business, services and contact details.',20::numeric,2),
 ('Portfolio Website','A personal portfolio to showcase your skills, work and experience.',30::numeric,3),
 ('Website with Database','A website that stores and manages information using a database.',50::numeric,4),
 ('Admin Dashboard','A website with an administration area for managing content or records.',70::numeric,5),
 ('Custom Project','Special features and larger systems are quoted after discussing the requirements.',0::numeric,6)
) as v(service_name,description,price,sort_order)
where not exists(select 1 from public.service_prices p where p.service_name=v.service_name);
