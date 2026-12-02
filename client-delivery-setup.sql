-- Client delivery portal: run once in Supabase SQL Editor.
create table if not exists public.project_deliveries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.client_projects(id) on delete cascade,
  title text not null,
  preview_url text,
  download_url text,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists project_deliveries_project_id_idx on public.project_deliveries(project_id);
alter table public.project_deliveries enable row level security;
revoke all on public.project_deliveries from anon, authenticated;
grant all on public.project_deliveries to service_role;
