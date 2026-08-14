-- Persist execution facts with assistant messages so chat attribution survives reloads.
alter table public.messages
add column if not exists metadata jsonb not null default '{}'::jsonb;
