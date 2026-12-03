-- MESHACK WEB DESIGN: soft-delete support for customer projects
-- Run this once in Supabase SQL Editor if the deleted_at column is not already present.
alter table public.client_projects
  add column if not exists deleted_at timestamptz;

create index if not exists client_projects_deleted_at_idx
  on public.client_projects (deleted_at);
