-- SECURITY DEFINER functions receive EXECUTE for PUBLIC by default. Limit the
-- agent control plane to signed-in callers only.

revoke all on function public.ensure_agent_states() from public, anon;
revoke all on function public.set_agent_state(text, text) from public, anon;
revoke all on function public.record_agent_run(text, uuid, text, integer) from public, anon;

grant execute on function public.ensure_agent_states() to authenticated;
grant execute on function public.set_agent_state(text, text) to authenticated;
grant execute on function public.record_agent_run(text, uuid, text, integer) to authenticated;