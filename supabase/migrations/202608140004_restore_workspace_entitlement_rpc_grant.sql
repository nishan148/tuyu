-- Restore the client-facing entitlement RPC grant if deployed privileges drifted.

revoke all on function public.workspace_entitlement_snapshot(uuid) from public, anon;
grant execute on function public.workspace_entitlement_snapshot(uuid) to authenticated;

revoke all on function public.workspace_billing_snapshot(uuid) from public, anon;
grant execute on function public.workspace_billing_snapshot(uuid) to authenticated;