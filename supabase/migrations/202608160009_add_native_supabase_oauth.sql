-- Store native Supabase Management API OAuth credentials for Studio.
-- These tables are intentionally inaccessible through the public Data API roles.

create table if not exists public.studio_supabase_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  token_expires_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, workspace_id)
);

create table if not exists public.studio_supabase_oauth_transactions (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code_verifier_ciphertext text not null,
  redirect_uri text not null,
  return_to text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists studio_supabase_oauth_transactions_expires_at_idx
  on public.studio_supabase_oauth_transactions(expires_at);

alter table public.studio_supabase_connections enable row level security;
alter table public.studio_supabase_oauth_transactions enable row level security;

revoke all on table public.studio_supabase_connections from public, anon, authenticated;
revoke all on table public.studio_supabase_oauth_transactions from public, anon, authenticated;

comment on table public.studio_supabase_connections is
  'Server-only encrypted Supabase Management API OAuth tokens for Studio connections.';
comment on table public.studio_supabase_oauth_transactions is
  'Server-only, one-time PKCE state for native Supabase OAuth callbacks.';

comment on column public.conversations.studio_backend_project_ref is
  'Non-secret Supabase project reference selected through the user-owned native Supabase OAuth connection.';
