-- Repair the shareable workspace join-link contract when the initial feature
-- migration was skipped or the PostgREST schema cache was built before it.

create table if not exists public.workspace_join_links (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_join_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists workspace_join_requests_pending_idx
  on public.workspace_join_requests(workspace_id, requester_id) where status = 'pending';
create index if not exists workspace_join_requests_workspace_status_idx
  on public.workspace_join_requests(workspace_id, status, created_at desc);
create index if not exists workspace_join_requests_requester_idx
  on public.workspace_join_requests(requester_id, created_at desc);

alter table public.workspace_join_links enable row level security;
alter table public.workspace_join_requests enable row level security;

drop policy if exists "workspace_join_links_managers" on public.workspace_join_links;
create policy "workspace_join_links_managers" on public.workspace_join_links
  for select to authenticated
  using ((select private.workspace_permission(workspace_id, 'manage_members', (select auth.uid()))));

drop policy if exists "workspace_join_requests_visible" on public.workspace_join_requests;
create policy "workspace_join_requests_visible" on public.workspace_join_requests
  for select to authenticated
  using (
    requester_id = (select auth.uid())
    or (select private.workspace_permission(workspace_id, 'manage_members', (select auth.uid())))
  );

create or replace function public.workspace_join_link(target_workspace uuid, rotate_token boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare link public.workspace_join_links;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if coalesce(private.workspace_role(target_workspace, auth.uid()), '') not in ('owner', 'admin') then
    raise exception 'WORKSPACE_MANAGEMENT_FORBIDDEN';
  end if;
  insert into public.workspace_join_links(workspace_id, created_by)
    values (target_workspace, auth.uid())
    on conflict (workspace_id) do update set
      token = case when rotate_token then gen_random_uuid() else public.workspace_join_links.token end,
      active = true,
      updated_at = now()
    returning * into link;
  return jsonb_build_object(
    'workspace_id', link.workspace_id,
    'token', link.token,
    'active', link.active,
    'updated_at', link.updated_at
  );
end;
$$;

create or replace function public.resolve_workspace_join_link(link_token uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare link public.workspace_join_links; workspace_name text; request_status text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into link from public.workspace_join_links where token = link_token and active;
  if link.workspace_id is null then raise exception 'JOIN_LINK_NOT_FOUND'; end if;
  select name into workspace_name from public.workspaces where id = link.workspace_id;
  if private.workspace_role(link.workspace_id, auth.uid()) is not null then request_status := 'member';
  else
    select status into request_status from public.workspace_join_requests
      where workspace_id = link.workspace_id and requester_id = auth.uid()
      order by created_at desc limit 1;
  end if;
  return jsonb_build_object(
    'workspace_id', link.workspace_id,
    'workspace_name', workspace_name,
    'status', coalesce(request_status, 'available')
  );
end;
$$;

create or replace function public.request_workspace_join(link_token uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare link public.workspace_join_links; request_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into link from public.workspace_join_links where token = link_token and active for update;
  if link.workspace_id is null then raise exception 'JOIN_LINK_NOT_FOUND'; end if;
  if private.workspace_role(link.workspace_id, auth.uid()) is not null then raise exception 'WORKSPACE_ALREADY_JOINED'; end if;
  if exists (select 1 from public.workspace_join_requests where workspace_id = link.workspace_id and requester_id = auth.uid() and status = 'pending') then
    raise exception 'JOIN_REQUEST_ALREADY_PENDING';
  end if;
  insert into public.workspace_join_requests(workspace_id, requester_id)
    values (link.workspace_id, auth.uid()) returning id into request_id;
  return request_id;
end;
$$;

create or replace function public.respond_workspace_join_request(join_request_id uuid, response text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare request public.workspace_join_requests; actor_role text; membership_added boolean := false;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if response not in ('approved', 'rejected') then raise exception 'INVALID_RESPONSE'; end if;
  select * into request from public.workspace_join_requests where id = join_request_id for update;
  if request.id is null then raise exception 'JOIN_REQUEST_NOT_FOUND'; end if;
  actor_role := private.workspace_role(request.workspace_id, auth.uid());
  if actor_role not in ('owner', 'admin') then raise exception 'WORKSPACE_MANAGEMENT_FORBIDDEN'; end if;
  if request.status <> 'pending' then raise exception 'JOIN_REQUEST_UNAVAILABLE'; end if;
  if response = 'approved' then
    insert into public.workspace_members(workspace_id, user_id, role, permissions)
      values (request.workspace_id, request.requester_id, 'member', private.team_member_permissions())
      on conflict (workspace_id, user_id) do nothing
      returning true into membership_added;
    if not coalesce(membership_added, false) and private.workspace_role(request.workspace_id, request.requester_id) is null then
      raise exception 'JOIN_REQUEST_APPROVAL_FAILED';
    end if;
  end if;
  update public.workspace_join_requests
    set status = response, reviewed_by = auth.uid(), responded_at = now(), updated_at = now()
    where id = request.id;
  return request.workspace_id;
end;
$$;

create or replace function public.workspace_join_request_queue(target_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if coalesce(private.workspace_role(target_workspace, auth.uid()), '') not in ('owner', 'admin') then
    raise exception 'WORKSPACE_MANAGEMENT_FORBIDDEN';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', request.id,
      'requester_id', request.requester_id,
      'name', coalesce(nullif(trim(profile.display_name), ''), split_part(coalesce(account.email, ''), '@', 1), 'MythMind user'),
      'email', account.email,
      'created_at', request.created_at
    ) order by request.created_at desc)
    from public.workspace_join_requests request
    join auth.users account on account.id = request.requester_id
    left join public.profiles profile on profile.id = request.requester_id
    where request.workspace_id = target_workspace and request.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

revoke all on public.workspace_join_links, public.workspace_join_requests from public, anon;
grant select on public.workspace_join_links, public.workspace_join_requests to authenticated;
revoke all on function public.workspace_join_link(uuid, boolean), public.resolve_workspace_join_link(uuid), public.request_workspace_join(uuid), public.respond_workspace_join_request(uuid, text), public.workspace_join_request_queue(uuid) from public, anon;
grant execute on function public.workspace_join_link(uuid, boolean), public.resolve_workspace_join_link(uuid), public.request_workspace_join(uuid), public.respond_workspace_join_request(uuid, text), public.workspace_join_request_queue(uuid) to authenticated;

alter table public.workspace_join_requests replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.workspace_join_requests;
exception when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';