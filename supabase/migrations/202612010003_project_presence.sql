create table if not exists public.project_presence (
 participant_key text primary key,
 project_id uuid references public.client_projects(id) on delete cascade,
 participant_role text not null check (participant_role in ('admin','customer')),
 is_typing boolean not null default false,
 last_seen timestamptz not null default now()
);
create index if not exists project_presence_project_idx on public.project_presence(project_id,participant_role);
alter table public.project_presence enable row level security;