-- Regular member and guest access is granted by team membership. Owner/admin
-- remain workspace operators; they keep full access through their role.

create or replace function private.team_member_permissions()
returns jsonb language sql immutable as $$
  select '{"chat":false,"billing":false,"agents":false,"integrations":false,"invite":false,"manage_members":false,"manage_teams":false,"manage_settings":false,"view_usage":false,"send_chat_messages":false,"settings":false}'::jsonb;
$$;

create or replace function public.update_workspace_member(target_workspace uuid,target_user uuid,requested_role text,requested_permissions jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare actor_role text;
begin
  if not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  actor_role := private.workspace_role(target_workspace,auth.uid());
  if requested_role not in ('admin','member','guest') then raise exception 'INVALID_ROLE'; end if;
  if private.workspace_role(target_workspace,target_user) = 'owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  if requested_role='admin' and actor_role<>'owner' then raise exception 'OWNER_REQUIRED_FOR_ADMIN'; end if;
  if private.workspace_role(target_workspace,target_user)='admin' and actor_role<>'owner' then raise exception 'OWNER_REQUIRED_FOR_ADMIN'; end if;
  update public.workspace_members
  set role=requested_role,
      permissions=case when requested_role='admin' then '{"chat":true,"billing":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"send_chat_messages":true,"settings":true}'::jsonb else private.team_member_permissions() end,
      updated_at=now()
  where workspace_id=target_workspace and user_id=target_user;
end;
$$;

create or replace function public.set_workspace_member_teams(target_workspace uuid,target_user uuid,target_teams uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  if private.workspace_role(target_workspace,target_user) is null then raise exception 'MEMBER_NOT_FOUND'; end if;
  if private.workspace_role(target_workspace,target_user)='owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  if exists(
    select 1 from unnest(coalesce(target_teams,'{}'::uuid[])) team_id
    where not exists(select 1 from public.workspace_teams where id=team_id and workspace_id=target_workspace)
  ) then raise exception 'TEAM_NOT_IN_WORKSPACE'; end if;
  delete from public.workspace_team_members tm
  using public.workspace_teams team
  where tm.team_id=team.id and team.workspace_id=target_workspace and tm.user_id=target_user;
  insert into public.workspace_team_members(team_id,user_id)
  select team_id,target_user from unnest(coalesce(target_teams,'{}'::uuid[])) team_id;
end;
$$;

create or replace function public.remove_workspace_member(target_workspace uuid,target_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if target_user <> auth.uid() and not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  if private.workspace_role(target_workspace,target_user) = 'owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  delete from public.workspace_team_members tm
  using public.workspace_teams team
  where tm.team_id=team.id and team.workspace_id=target_workspace and tm.user_id=target_user;
  delete from public.workspace_members where workspace_id=target_workspace and user_id=target_user;
  update public.profiles set active_workspace_id=null where id=target_user and active_workspace_id=target_workspace;
end;
$$;

create or replace function public.respond_workspace_invitation(invitation_id uuid,response text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation public.workspace_invitations; account_email text:=lower(coalesce(auth.jwt()->>'email',''));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if response not in ('accepted','rejected') then raise exception 'INVALID_RESPONSE'; end if;
  select * into invitation from public.workspace_invitations where id=invitation_id for update;
  if invitation.id is null or lower(invitation.email)<>account_email then raise exception 'INVITATION_NOT_FOUND'; end if;
  if invitation.status<>'pending' or invitation.expires_at<=now() then raise exception 'INVITATION_UNAVAILABLE'; end if;
  if response='accepted' and exists(select 1 from public.workspace_members where user_id=auth.uid()) then raise exception 'WORKSPACE_ALREADY_EXISTS'; end if;
  update public.workspace_invitations set status=response,responded_at=now() where id=invitation_id;
  if response='accepted' then
    insert into public.workspace_members(workspace_id,user_id,role,permissions)
    values(invitation.workspace_id,auth.uid(),invitation.role,
      case when invitation.role='admin' then '{"chat":true,"billing":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"send_chat_messages":true,"settings":true}'::jsonb else private.team_member_permissions() end);
    update public.profiles set active_workspace_id=invitation.workspace_id,updated_at=now() where id=auth.uid();
  end if;
  return invitation.workspace_id;
end;
$$;

update public.workspace_members
set permissions=private.team_member_permissions()
where role in ('member','guest');

revoke all on function public.set_workspace_member_teams(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.set_workspace_member_teams(uuid,uuid,uuid[]) to authenticated;