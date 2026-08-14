-- A chat permission must include the ability to participate in chat. Keep the
-- legacy send_chat_messages flag as an alias so existing teams remain valid.

create or replace function private.workspace_permission(target_workspace uuid, permission_name text, target_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    wm.role in ('owner','admin')
    or coalesce((wm.permissions ->> permission_name)::boolean,false)
    or (permission_name in ('chat','send_chat_messages') and (
      coalesce((wm.permissions ->> 'chat')::boolean,false)
      or coalesce((wm.permissions ->> 'send_chat_messages')::boolean,false)
    ))
    or (permission_name = 'settings' and coalesce((wm.permissions ->> 'manage_settings')::boolean,false))
    or exists (
      select 1
      from public.workspace_team_members tm
      join public.workspace_teams wt on wt.id = tm.team_id
      where wt.workspace_id = target_workspace
        and tm.user_id = target_user
        and (
          coalesce((wt.permissions ->> permission_name)::boolean,false)
          or (permission_name in ('chat','send_chat_messages') and (
            coalesce((wt.permissions ->> 'chat')::boolean,false)
            or coalesce((wt.permissions ->> 'send_chat_messages')::boolean,false)
          ))
          or (permission_name = 'settings' and coalesce((wt.permissions ->> 'settings')::boolean,false))
        )
    ), false)
  from public.workspace_members wm
  where wm.workspace_id = target_workspace and wm.user_id = target_user;
$$;