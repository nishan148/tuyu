-- Ensure an actor without a workspace role cannot review join requests.

create or replace function public.respond_workspace_join_request(join_request_id uuid, response text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare request public.workspace_join_requests; actor_role text; membership_added boolean := false;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if response not in ('approved', 'rejected') then raise exception 'INVALID_RESPONSE'; end if;
  select * into request from public.workspace_join_requests where id = join_request_id for update;
  if request.id is null then raise exception 'JOIN_REQUEST_NOT_FOUND'; end if;
  actor_role := private.workspace_role(request.workspace_id, auth.uid());
  if coalesce(actor_role, '') not in ('owner', 'admin') then raise exception 'WORKSPACE_MANAGEMENT_FORBIDDEN'; end if;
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

revoke all on function public.respond_workspace_join_request(uuid, text) from public, anon;
grant execute on function public.respond_workspace_join_request(uuid, text) to authenticated;

notify pgrst, 'reload schema';