-- Classify Studio projects explicitly so chat conversations and Studio projects
-- have independent lists, archives, and entitlement counts.

alter table public.conversations
add column if not exists is_studio_project boolean not null default false;

update public.conversations conversation
set is_studio_project = true
where conversation.title like 'Studio ·%'
   or exists (
     select 1
     from public.messages message
     where message.conversation_id = conversation.id
       and message.metadata ? 'artifactRequest'
       and message.metadata->'artifactRequest' ? 'projectKind'
   );

create index if not exists conversations_workspace_studio_updated_idx
on public.conversations(workspace_id, is_studio_project, updated_at desc);

create or replace function public.studio_project_entitlement(target_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare plan_id_value text := 'free'; project_limit integer := 1; project_count integer := 0;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
  if target_workspace is not null then
    if private.workspace_role(target_workspace,auth.uid()) is null then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
    plan_id_value:=private.workspace_plan(target_workspace);
    select count(*) into project_count from public.conversations
      where workspace_id=target_workspace and is_studio_project;
  else
    select count(*) into project_count from public.conversations
      where workspace_id is null and user_id=auth.uid() and is_studio_project;
  end if;
  project_limit:=case plan_id_value when 'free' then 1 when 'hustler' then 2 when 'pro' then 5 when 'team' then 10 when 'startup' then null else 1 end;
  return jsonb_build_object('plan',plan_id_value,'project_count',project_count,'project_limit',project_limit,'can_create',project_limit is null or project_count<project_limit);
end;
$$;

create or replace function public.create_studio_project(target_workspace uuid,project_title text,project_model text default 'Wynsa 0.1')
returns public.conversations language plpgsql security definer set search_path = '' as $$
declare entitlement jsonb; created public.conversations; lock_key bigint;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
  if target_workspace is not null and not private.workspace_permission(target_workspace,'send_chat_messages',auth.uid()) then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
  lock_key:=hashtextextended(coalesce(target_workspace::text,auth.uid()::text) || ':studio-projects',0);
  perform pg_advisory_xact_lock(lock_key);
  entitlement:=public.studio_project_entitlement(target_workspace);
  if not coalesce((entitlement->>'can_create')::boolean,false) then raise exception 'PLAN_STUDIO_PROJECT_LIMIT_REACHED'; end if;
  insert into public.conversations(user_id,workspace_id,title,model,is_studio_project)
    values(auth.uid(),target_workspace,left(coalesce(nullif(trim(project_title),''),'Untitled project'),120),coalesce(nullif(trim(project_model),''),'Wynsa 0.1'),true)
    returning * into created;
  return created;
end;
$$;

revoke all on function public.studio_project_entitlement(uuid) from public,anon;
revoke all on function public.create_studio_project(uuid,text,text) from public,anon;
grant execute on function public.studio_project_entitlement(uuid) to authenticated;
grant execute on function public.create_studio_project(uuid,text,text) to authenticated;