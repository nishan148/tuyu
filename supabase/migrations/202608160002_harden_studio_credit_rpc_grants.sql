-- Recreating a function must not make the server-authoritative debit endpoint
-- public. Authenticated users may invoke it, while each function still checks
-- auth.uid() and workspace permissions internally.
revoke all on function public.consume_credits(text, text) from public, anon;
grant execute on function public.consume_credits(text, text) to authenticated;
revoke all on function public.consume_workspace_credits(uuid, text, text) from public, anon;
grant execute on function public.consume_workspace_credits(uuid, text, text) to authenticated;

-- A fresh database applies the paid-renewal hardening migration before this
-- Studio compatibility migration. Restore that richer function when its
-- private billing-state helper exists; older deployed databases keep their
-- compatible function until the complete billing hardening migration lands.
do $migration$
begin
  if to_regprocedure('private.enforce_workspace_billing_state(uuid)') is not null then
    execute $function$
      create or replace function public.consume_workspace_credits(target_workspace uuid,usage_action text,usage_model text)
      returns jsonb language plpgsql security definer set search_path='' as $body$
      declare wallet public.workspace_credit_wallets; subscription public.workspace_subscriptions; plan public.billing_plans;
        debit integer; new_balance integer; safe_timezone text; billing_state text; next_reset timestamptz;
      begin
        if not private.workspace_permission(target_workspace,'send_chat_messages',auth.uid()) then raise exception 'CHAT_FORBIDDEN'; end if;
        debit:=case usage_action when 'Agent run' then 3 when 'Studio creation' then 3 when 'Response retry' then 2 else null end;
        if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
        insert into public.workspace_credit_wallets(workspace_id) values(target_workspace) on conflict do nothing;
        billing_state:=private.enforce_workspace_billing_state(target_workspace);
        select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
        select * into subscription from public.workspace_subscriptions where workspace_id=target_workspace;
        if billing_state='grace' then raise exception 'SUBSCRIPTION_PAYMENT_REQUIRED'; end if;
        plan:=private.workspace_plan_entitlements(target_workspace);
        if usage_model ~* '(beta|pre[- ]?launch)' and not plan.beta_models then raise exception 'MODEL_REQUIRES_UPGRADE'; end if;
        safe_timezone:=coalesce(nullif(wallet.timezone,''),'UTC');
        if (wallet.plan_id='free' or wallet.credit_interval='daily') and (wallet.next_grant_at is null or now()>=wallet.next_grant_at) then
          next_reset:=private.next_daily_credit_grant(safe_timezone);
          if wallet.plan_id<>'free' then next_reset:=least(next_reset,subscription.current_period_end); end if;
          update public.workspace_credit_wallets set balance=allowance,next_grant_at=next_reset,updated_at=now()
            where workspace_id=target_workspace returning * into wallet;
        end if;
        update public.workspace_credit_wallets set balance=balance-debit,updated_at=now()
          where workspace_id=target_workspace and balance>=debit returning balance into new_balance;
        if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
        insert into public.workspace_credit_usage(workspace_id,user_id,action,model,credits)
          values(target_workspace,auth.uid(),usage_action,usage_model,debit);
        if private.workspace_permission(target_workspace,'billing',auth.uid()) or private.workspace_permission(target_workspace,'view_usage',auth.uid()) then
          return jsonb_build_object('plan',wallet.plan_id,'total',wallet.allowance,'remaining',new_balance,
            'used',wallet.allowance-new_balance,'next_grant_at',wallet.next_grant_at,'credit_interval',wallet.credit_interval,
            'billing_state',billing_state,'grace_ends_at',subscription.grace_ends_at,'rollover',false,'workspace_id',target_workspace);
        end if;
        return jsonb_build_object('restricted',true,'workspace_id',target_workspace);
      end;
      $body$;
    $function$;
    revoke all on function public.consume_workspace_credits(uuid, text, text) from public, anon;
    grant execute on function public.consume_workspace_credits(uuid, text, text) to authenticated;
  end if;
end;
$migration$;