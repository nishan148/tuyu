create or replace function private.team_member_permissions()
returns jsonb language sql immutable set search_path = '' as $$
  select '{"chat":false,"billing":false,"agents":false,"integrations":false,"invite":false,"manage_members":false,"manage_teams":false,"manage_settings":false,"view_usage":false,"send_chat_messages":false,"settings":false}'::jsonb;
$$;

create or replace function public.delete_workspace_team(target_team uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare workspace_id_value uuid;
begin
  select workspace_id into workspace_id_value from public.workspace_teams where id=target_team;
  if workspace_id_value is null then raise exception 'TEAM_NOT_FOUND'; end if;
  if not private.workspace_permission(workspace_id_value,'manage_teams',auth.uid()) then raise exception 'TEAM_MANAGEMENT_FORBIDDEN'; end if;
  delete from public.workspace_teams where id=target_team;
end;
$$;

revoke all on function public.delete_workspace_team(uuid) from public,anon;
grant execute on function public.delete_workspace_team(uuid) to authenticated;