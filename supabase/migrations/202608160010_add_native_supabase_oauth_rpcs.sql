-- Allow the backend to persist encrypted OAuth credentials without a service-role key.
-- Authenticated calls remain scoped to auth.uid() and the active workspace. The
-- callback uses the 256-bit, one-time OAuth state as its bearer capability.

create or replace function public.create_studio_supabase_oauth_transaction(
  target_workspace uuid,
  transaction_state_hash text,
  transaction_code_verifier_ciphertext text,
  transaction_redirect_uri text,
  transaction_return_to text,
  transaction_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not public.workspace_has_permission(target_workspace, 'integrations') then
    raise exception 'Backend integration permission required.' using errcode = '42501';
  end if;
  if transaction_state_hash !~ '^[0-9a-f]{64}$'
     or length(transaction_code_verifier_ciphertext) not between 20 and 2048
     or transaction_redirect_uri !~ '^https?://'
     or transaction_return_to !~ '^/[^/]'
     or length(transaction_return_to) > 1200
     or transaction_expires_at <= now()
     or transaction_expires_at > now() + interval '15 minutes' then
    raise exception 'Invalid OAuth transaction.' using errcode = '22023';
  end if;

  delete from public.studio_supabase_oauth_transactions
  where expires_at < now() - interval '1 day' or used_at < now() - interval '1 day';

  insert into public.studio_supabase_oauth_transactions (
    state_hash, user_id, workspace_id, code_verifier_ciphertext,
    redirect_uri, return_to, expires_at
  ) values (
    transaction_state_hash, actor, target_workspace,
    transaction_code_verifier_ciphertext, transaction_redirect_uri,
    transaction_return_to, transaction_expires_at
  );
end;
$$;

create or replace function public.read_studio_supabase_connection(target_workspace uuid)
returns table (
  access_token_ciphertext text,
  refresh_token_ciphertext text,
  token_expires_at timestamptz,
  connected_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not public.workspace_has_permission(target_workspace, 'integrations') then
    raise exception 'Backend integration permission required.' using errcode = '42501';
  end if;

  return query
  select c.access_token_ciphertext, c.refresh_token_ciphertext,
    c.token_expires_at, c.connected_at, c.updated_at
  from public.studio_supabase_connections c
  where c.user_id = actor and c.workspace_id = target_workspace;
end;
$$;

create or replace function public.upsert_studio_supabase_connection(
  target_workspace uuid,
  encrypted_access_token text,
  encrypted_refresh_token text,
  access_token_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not public.workspace_has_permission(target_workspace, 'integrations') then
    raise exception 'Backend integration permission required.' using errcode = '42501';
  end if;
  if length(encrypted_access_token) not between 20 and 8192
     or length(encrypted_refresh_token) not between 20 and 8192 then
    raise exception 'Invalid encrypted OAuth credential.' using errcode = '22023';
  end if;

  insert into public.studio_supabase_connections (
    user_id, workspace_id, access_token_ciphertext,
    refresh_token_ciphertext, token_expires_at, updated_at
  ) values (
    actor, target_workspace, encrypted_access_token,
    encrypted_refresh_token, access_token_expires_at, now()
  )
  on conflict (user_id, workspace_id) do update set
    access_token_ciphertext = excluded.access_token_ciphertext,
    refresh_token_ciphertext = excluded.refresh_token_ciphertext,
    token_expires_at = excluded.token_expires_at,
    updated_at = now();
end;
$$;

create or replace function public.read_studio_supabase_oauth_transaction(requested_state_hash text)
returns table (
  code_verifier_ciphertext text,
  redirect_uri text,
  return_to text
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select t.code_verifier_ciphertext, t.redirect_uri, t.return_to
  from public.studio_supabase_oauth_transactions t
  where t.state_hash = requested_state_hash
    and requested_state_hash ~ '^[0-9a-f]{64}$'
    and t.used_at is null
    and t.expires_at > now();
$$;

create or replace function public.complete_studio_supabase_oauth_transaction(
  requested_state_hash text,
  encrypted_access_token text,
  encrypted_refresh_token text,
  access_token_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  transaction_row public.studio_supabase_oauth_transactions%rowtype;
begin
  if requested_state_hash !~ '^[0-9a-f]{64}$'
     or length(encrypted_access_token) not between 20 and 8192
     or length(encrypted_refresh_token) not between 20 and 8192 then
    raise exception 'Invalid OAuth completion.' using errcode = '22023';
  end if;

  select * into transaction_row
  from public.studio_supabase_oauth_transactions t
  where t.state_hash = requested_state_hash
    and t.used_at is null
    and t.expires_at > now()
  for update;

  if transaction_row.state_hash is null then
    raise exception 'OAuth transaction expired or already used.' using errcode = 'P0002';
  end if;

  insert into public.studio_supabase_connections (
    user_id, workspace_id, access_token_ciphertext,
    refresh_token_ciphertext, token_expires_at, updated_at
  ) values (
    transaction_row.user_id, transaction_row.workspace_id,
    encrypted_access_token, encrypted_refresh_token,
    access_token_expires_at, now()
  )
  on conflict (user_id, workspace_id) do update set
    access_token_ciphertext = excluded.access_token_ciphertext,
    refresh_token_ciphertext = excluded.refresh_token_ciphertext,
    token_expires_at = excluded.token_expires_at,
    updated_at = now();

  update public.studio_supabase_oauth_transactions
  set used_at = now()
  where state_hash = requested_state_hash;
end;
$$;

revoke all on function public.create_studio_supabase_oauth_transaction(uuid, text, text, text, text, timestamptz) from public, anon;
revoke all on function public.read_studio_supabase_connection(uuid) from public, anon;
revoke all on function public.upsert_studio_supabase_connection(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.read_studio_supabase_oauth_transaction(text) from public;
revoke all on function public.complete_studio_supabase_oauth_transaction(text, text, text, timestamptz) from public;

grant execute on function public.create_studio_supabase_oauth_transaction(uuid, text, text, text, text, timestamptz) to authenticated;
grant execute on function public.read_studio_supabase_connection(uuid) to authenticated;
grant execute on function public.upsert_studio_supabase_connection(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.read_studio_supabase_oauth_transaction(text) to anon, authenticated;
grant execute on function public.complete_studio_supabase_oauth_transaction(text, text, text, timestamptz) to anon, authenticated;

comment on function public.read_studio_supabase_oauth_transaction(text) is
  'Reads an unexpired encrypted PKCE transaction by its 256-bit OAuth state hash.';
comment on function public.complete_studio_supabase_oauth_transaction(text, text, text, timestamptz) is
  'Atomically stores encrypted OAuth tokens and consumes the one-time OAuth state.';