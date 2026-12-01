-- Add bilateral read receipts to project conversations.
alter table public.project_messages add column if not exists read_at timestamptz;
create index if not exists project_messages_unread_idx
  on public.project_messages(project_id, sender_role) where read_at is null;
