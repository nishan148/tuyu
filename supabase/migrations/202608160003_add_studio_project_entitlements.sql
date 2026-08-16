-- Studio projects are conversation-backed. This RPC is the authoritative plan/count
-- snapshot used before creating a new Studio conversation.

create or replace function public.studio_project_entitlement(target_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  plan_id_value text := 'free';
  project_limit integer := 1;
  project_count integer := 0;
begin
  if target_workspace is not null then
    if private.workspace_role(target_workspace, auth.uid()) is null then
      raise exception 'WORKSPACE_ACCESS_DENIED';
    end if;
    plan_id_value := private.workspace_plan(target_workspace);
    select count(*) into project_count
    from public.conversations
    where workspace_id = target_workspace
      and (title like 'Studio ·%' or exists (
        select 1 from public.messages
        where messages.conversation_id = conversations.id
          and (messages.metadata ? 'artifactRequest' or messages.metadata ? 'artifacts')
      ));
  else
    select count(*) into project_count
    from public.conversations
    where workspace_id is null and user_id = auth.uid()
      and (title like 'Studio ·%' or exists (
        select 1 from public.messages
        where messages.conversation_id = conversations.id
          and (messages.metadata ? 'artifactRequest' or messages.metadata ? 'artifacts')
      ));
  end if;

  project_limit := case plan_id_value
    when 'free' then 1
    when 'hustler' then 2
    when 'pro' then 5
    when 'team' then 10
    when 'startup' then null
    else 1
  end;

  return jsonb_build_object(
    'plan', plan_id_value,
    'project_count', project_count,
    'project_limit', project_limit,
    'can_create', project_limit is null or project_count < project_limit
  );
end;
$$;

revoke all on function public.studio_project_entitlement(uuid) from public, anon;
grant execute on function public.studio_project_entitlement(uuid) to authenticated;

create or replace function public.create_studio_project(
  target_workspace uuid,
  project_title text,
  project_model text default 'Wynsa 0.1'
)
returns public.conversations
language plpgsql
security definer
set search_path = ''
as $$
declare
  entitlement jsonb;
  created public.conversations;
  lock_key bigint;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
  if target_workspace is not null and not private.workspace_permission(target_workspace, 'send_chat_messages', auth.uid()) then
    raise exception 'WORKSPACE_ACCESS_DENIED';
  end if;
  lock_key := hashtextextended(coalesce(target_workspace::text, auth.uid()::text) || ':studio-projects', 0);
  perform pg_advisory_xact_lock(lock_key);
  entitlement := public.studio_project_entitlement(target_workspace);
  if not coalesce((entitlement->>'can_create')::boolean, false) then
    raise exception 'PLAN_STUDIO_PROJECT_LIMIT_REACHED';
  end if;
  insert into public.conversations(user_id, workspace_id, title, model)
  values(auth.uid(), target_workspace, left(coalesce(nullif(trim(project_title), ''), 'Studio · Untitled project'), 120), coalesce(nullif(trim(project_model), ''), 'Wynsa 0.1'))
  returning * into created;
  return created;
end;
$$;

revoke all on function public.create_studio_project(uuid, text, text) from public, anon;
grant execute on function public.create_studio_project(uuid, text, text) to authenticated;