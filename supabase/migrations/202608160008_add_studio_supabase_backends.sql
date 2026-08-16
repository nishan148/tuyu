-- Store non-secret Supabase project bindings for Studio projects.

alter table public.conversations
  add column if not exists studio_backend_provider text,
  add column if not exists studio_backend_project_ref text,
  add column if not exists studio_backend_project_name text;

alter table public.conversations
  drop constraint if exists conversations_studio_backend_provider_check,
  add constraint conversations_studio_backend_provider_check
    check (studio_backend_provider is null or (is_studio_project and studio_backend_provider = 'supabase')),
  drop constraint if exists conversations_studio_backend_project_ref_check,
  add constraint conversations_studio_backend_project_ref_check
    check (studio_backend_project_ref is null or studio_backend_project_ref ~ '^[a-z0-9]{20}$');

create index if not exists conversations_studio_backend_project_ref_idx
  on public.conversations(studio_backend_project_ref)
  where studio_backend_project_ref is not null;

comment on column public.conversations.studio_backend_project_ref is
  'Non-secret Supabase project reference selected through the user-owned Supabase OAuth connection.';