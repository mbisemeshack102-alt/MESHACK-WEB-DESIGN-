-- MESHACK WEB DESIGN banner storage repair
-- Run this in Supabase SQL Editor as project owner.
-- Preserve the existing site-assets bucket; this only ensures it is public and repairs policies.

insert into storage.buckets (id, name, public)
values ('site-assets','site-assets',true)
on conflict (id) do update set public=true;

drop policy if exists "Public can view site-assets" on storage.objects;
create policy "Public can view site-assets"
on storage.objects for select
using (bucket_id='site-assets');

drop policy if exists "Admins can upload site-assets" on storage.objects;
create policy "Admins can upload site-assets"
on storage.objects for insert to authenticated
with check (bucket_id='site-assets' and public.is_site_admin());

drop policy if exists "Admins can update site-assets" on storage.objects;
create policy "Admins can update site-assets"
on storage.objects for update to authenticated
using (bucket_id='site-assets' and public.is_site_admin())
with check (bucket_id='site-assets' and public.is_site_admin());
