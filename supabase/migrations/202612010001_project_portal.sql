-- Bilateral project workflow for MESHACK WEB DESIGN
create extension if not exists pgcrypto;

create table if not exists public.client_projects (
  id uuid primary key default gen_random_uuid(),
  project_code text not null unique,
  customer_name text not null,
  customer_email text not null,
  service text not null,
  description text not null,
  budget text,
  deadline date,
  status text not null default 'new' check (status in ('new','reviewing','accepted','in_progress','review_requested','delivered','completed','declined')),
  access_token_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.client_projects(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer','admin')),
  message text not null check (char_length(message) between 1 and 5000),
  attachment_url text,
  created_at timestamptz not null default now()
);

create index if not exists client_projects_created_at_idx on public.client_projects(created_at desc);
create index if not exists project_messages_project_created_idx on public.project_messages(project_id, created_at);

alter table public.client_projects enable row level security;
alter table public.project_messages enable row level security;

-- Intentionally no anon/authenticated table policies. All access is mediated
-- by the project-portal Edge Function using the service role key.
