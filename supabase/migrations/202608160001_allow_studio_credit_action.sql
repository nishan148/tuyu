-- Studio generation is a standard 3-credit run with a distinct audit label.
-- Keep the debit atomic and server-owned while allowing both workspace and
-- legacy personal-wallet deployments to record the Studio action directly.

create or replace function public.consume_credits(usage_action text, usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare snapshot jsonb; new_balance integer; allowance integer; debit integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if char_length(usage_action) not between 1 and 100 or char_length(usage_model) not between 1 and 100 then
    raise exception 'INVALID_USAGE_METADATA';
  end if;
  debit := case usage_action when 'Agent run' then 3 when 'Studio creation' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
  snapshot := public.credit_snapshot(coalesce((select timezone from public.credit_wallets where user_id = auth.uid()), 'UTC'));
  allowance := (snapshot->>'total')::integer;
  update public.credit_wallets set balance = balance - debit, updated_at = now()
    where user_id = auth.uid() and balance >= debit returning balance into new_balance;
  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.credit_usage(user_id, action, model, credits) values (auth.uid(), usage_action, usage_model, debit);
  return jsonb_build_object('plan', snapshot->>'plan', 'total', allowance, 'remaining', new_balance,
    'used', allowance - new_balance, 'next_grant_at', snapshot->>'next_grant_at');
end;
$$;

create or replace function public.consume_workspace_credits(target_workspace uuid, usage_action text, usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.workspace_credit_wallets; plan public.billing_plans; debit integer; new_balance integer; safe_timezone text; next_reset timestamptz;
begin
  if not private.workspace_permission(target_workspace, 'send_chat_messages', auth.uid()) then raise exception 'CHAT_FORBIDDEN'; end if;
  debit := case usage_action when 'Agent run' then 3 when 'Studio creation' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
  insert into public.workspace_credit_wallets(workspace_id) values(target_workspace) on conflict do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id = target_workspace for update;
  plan := private.workspace_plan_entitlements(target_workspace);
  if usage_model ~* '(beta|pre[- ]?launch)' and not plan.beta_models then raise exception 'MODEL_REQUIRES_UPGRADE'; end if;
  safe_timezone := coalesce(nullif(wallet.timezone, ''), 'UTC');
  if wallet.next_grant_at is null or now() >= wallet.next_grant_at then
    next_reset := case when wallet.credit_interval = 'monthly' then greatest(now(), coalesce(wallet.next_grant_at, now())) + interval '1 month'
      else (((now() at time zone safe_timezone)::date + 1)::timestamp at time zone safe_timezone) end;
    update public.workspace_credit_wallets set balance = allowance, next_grant_at = next_reset, updated_at = now()
      where workspace_id = target_workspace returning * into wallet;
  end if;
  update public.workspace_credit_wallets set balance = balance - debit, updated_at = now()
    where workspace_id = target_workspace and balance >= debit returning balance into new_balance;
  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.workspace_credit_usage(workspace_id, user_id, action, model, credits)
    values(target_workspace, auth.uid(), usage_action, usage_model, debit);
  if private.workspace_permission(target_workspace, 'billing', auth.uid()) or private.workspace_permission(target_workspace, 'view_usage', auth.uid()) then
    return jsonb_build_object('plan', wallet.plan_id, 'total', wallet.allowance, 'remaining', new_balance,
      'used', wallet.allowance - new_balance, 'next_grant_at', wallet.next_grant_at,
      'credit_interval', wallet.credit_interval, 'workspace_id', target_workspace);
  end if;
  return jsonb_build_object('restricted', true, 'workspace_id', target_workspace);
end;
$$;