-- Payment-verified, non-rollover billing periods with a 24-hour renewal grace.

alter table public.billing_plans add column if not exists price_monthly_cents integer not null default 0;
alter table public.billing_plans add column if not exists rollover_enabled boolean not null default false;
alter table public.billing_plans drop constraint if exists billing_plans_price_monthly_cents_check;
alter table public.billing_plans add constraint billing_plans_price_monthly_cents_check check(price_monthly_cents>=0);

update public.billing_plans set price_monthly_cents=case id
  when 'free' then 0 when 'hustler' then 300 when 'pro' then 2900
  when 'team' then 9900 when 'startup' then 29900 end,
  credits=case id when 'free' then 100 when 'hustler' then 300 when 'pro' then 10000 when 'team' then 40000 when 'startup' then 100000 end,
  credit_interval=case when id in ('free','hustler') then 'daily' else 'monthly' end,
  rollover_enabled=false;

alter table public.workspace_subscriptions add column if not exists grace_ends_at timestamptz;
alter table public.workspace_subscriptions add column if not exists payment_verified_at timestamptz;
alter table public.workspace_subscriptions add column if not exists last_reconciled_at timestamptz;

-- Requested launch reset: every existing account/workspace starts from Free.
update public.workspace_credit_wallets set
  plan_id='free',allowance=100,balance=100,credit_interval='daily',
  next_grant_at=(((now() at time zone coalesce(nullif(timezone,''),'UTC'))::date+1)::timestamp at time zone coalesce(nullif(timezone,''),'UTC')),
  updated_at=now();

update public.workspace_subscriptions set
  dodo_subscription_id=null,dodo_customer_id=null,dodo_product_id=null,plan_id='free',status='inactive',
  current_period_start=null,current_period_end=null,cancel_at_period_end=false,grace_ends_at=null,
  payment_verified_at=null,last_reconciled_at=null,updated_at=now();

update public.credit_wallets set plan_id='free',balance=100,
  next_grant_at=(((now() at time zone coalesce(nullif(timezone,''),'UTC'))::date+1)::timestamp at time zone coalesce(nullif(timezone,''),'UTC')),
  updated_at=now();

create or replace function private.next_daily_credit_grant(target_timezone text)
returns timestamptz language sql stable set search_path='' as $$
  select (((now() at time zone coalesce(nullif(target_timezone,''),'UTC'))::date+1)::timestamp at time zone coalesce(nullif(target_timezone,''),'UTC'));
$$;

create or replace function private.downgrade_workspace_billing(target_workspace uuid)
returns void language plpgsql security definer set search_path='' as $$
declare safe_timezone text;
begin
  select coalesce(nullif(timezone,''),'UTC') into safe_timezone from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  update public.workspace_credit_wallets set plan_id='free',allowance=100,balance=100,credit_interval='daily',
    next_grant_at=private.next_daily_credit_grant(safe_timezone),updated_at=now() where workspace_id=target_workspace;
  update public.workspace_subscriptions set plan_id='free',status='expired',grace_ends_at=null,
    cancel_at_period_end=false,updated_at=now() where workspace_id=target_workspace;
end;
$$;

create or replace function private.enforce_workspace_billing_state(target_workspace uuid)
returns text language plpgsql security definer set search_path='' as $$
declare wallet public.workspace_credit_wallets; subscription public.workspace_subscriptions; grace_deadline timestamptz;
begin
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  if wallet.workspace_id is null or wallet.plan_id='free' then return 'active'; end if;
  select * into subscription from public.workspace_subscriptions where workspace_id=target_workspace for update;
  if subscription.workspace_id is null or subscription.dodo_subscription_id is null or subscription.plan_id<>wallet.plan_id or subscription.current_period_end is null then
    perform private.downgrade_workspace_billing(target_workspace); return 'downgraded';
  end if;
  if subscription.status='active' and now()<subscription.current_period_end then return 'active'; end if;
  grace_deadline:=coalesce(subscription.grace_ends_at,
    case when subscription.status='active' then subscription.current_period_end+interval '24 hours' else now()+interval '24 hours' end);
  if now()>=grace_deadline then perform private.downgrade_workspace_billing(target_workspace); return 'downgraded'; end if;
  update public.workspace_subscriptions set status='past_due',grace_ends_at=grace_deadline,updated_at=now() where workspace_id=target_workspace;
  update public.workspace_credit_wallets set balance=0,next_grant_at=null,updated_at=now() where workspace_id=target_workspace;
  return 'grace';
end;
$$;

create or replace function public.enforce_subscription_grace_periods()
returns integer language plpgsql security definer set search_path='' as $$
declare target record; processed integer:=0;
begin
  for target in select workspace_id from public.workspace_credit_wallets where plan_id<>'free' loop
    perform private.enforce_workspace_billing_state(target.workspace_id); processed:=processed+1;
  end loop;
  return processed;
end;
$$;

create or replace function public.apply_dodo_subscription_event(
  webhook_event_id text,webhook_event_type text,target_workspace uuid,
  dodo_subscription_id text,dodo_customer_id text,dodo_product_id text,
  subscription_status text,plan_identifier text,current_period_start timestamptz,
  current_period_end timestamptz,cancel_at_period_end boolean,event_payload jsonb
)
returns boolean language plpgsql security definer set search_path='' as $$
declare plan public.billing_plans; wallet public.workspace_credit_wallets; existing public.workspace_subscriptions;
  verified boolean; should_grant boolean; daily_grant timestamptz;
begin
  if webhook_event_id is null or trim(webhook_event_id)='' then raise exception 'WEBHOOK_EVENT_ID_REQUIRED'; end if;
  select * into plan from public.billing_plans where id=plan_identifier;
  if plan.id is null or plan.id='free' then raise exception 'UNKNOWN_PAID_BILLING_PLAN'; end if;
  if plan.dodo_product_id is distinct from dodo_product_id then raise exception 'PRODUCT_PLAN_MISMATCH'; end if;
  if not exists(select 1 from public.workspaces where id=target_workspace) then raise exception 'WORKSPACE_NOT_FOUND'; end if;

  insert into public.billing_webhook_events(event_id,event_type,workspace_id,payload)
  values(webhook_event_id,webhook_event_type,target_workspace,coalesce(event_payload,'{}'::jsonb)) on conflict(event_id) do nothing;
  if not found then return false; end if;

  select * into existing from public.workspace_subscriptions where workspace_id=target_workspace for update;
  verified:=lower(subscription_status)='active' and current_period_end is not null and current_period_end>now();
  should_grant:=verified and (existing.dodo_subscription_id is distinct from dodo_subscription_id
    or existing.plan_id is distinct from plan.id or existing.current_period_end is null
    or current_period_end>existing.current_period_end);

  insert into public.workspace_subscriptions(
    workspace_id,dodo_subscription_id,dodo_customer_id,dodo_product_id,plan_id,status,current_period_start,
    current_period_end,cancel_at_period_end,grace_ends_at,payment_verified_at,last_reconciled_at
  ) values(
    target_workspace,dodo_subscription_id,dodo_customer_id,dodo_product_id,
    case when verified then plan.id else coalesce(existing.plan_id,'free') end,lower(subscription_status),
    current_period_start,current_period_end,coalesce(cancel_at_period_end,false),null,
    case when verified then now() else existing.payment_verified_at end,now()
  ) on conflict(workspace_id) do update set
    dodo_subscription_id=excluded.dodo_subscription_id,
    dodo_customer_id=coalesce(excluded.dodo_customer_id,public.workspace_subscriptions.dodo_customer_id),
    dodo_product_id=excluded.dodo_product_id,
    plan_id=case when verified then plan.id else public.workspace_subscriptions.plan_id end,
    status=excluded.status,current_period_start=coalesce(excluded.current_period_start,public.workspace_subscriptions.current_period_start),
    current_period_end=coalesce(excluded.current_period_end,public.workspace_subscriptions.current_period_end),
    cancel_at_period_end=excluded.cancel_at_period_end,
    grace_ends_at=case when verified then null when public.workspace_subscriptions.plan_id<>'free'
      then coalesce(public.workspace_subscriptions.grace_ends_at,now()+interval '24 hours')
      else public.workspace_subscriptions.grace_ends_at end,
    payment_verified_at=case when verified then now() else public.workspace_subscriptions.payment_verified_at end,
    last_reconciled_at=now(),updated_at=now();

  if verified then
    insert into public.workspace_credit_wallets(workspace_id) values(target_workspace) on conflict do nothing;
    select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
    daily_grant:=private.next_daily_credit_grant(wallet.timezone);
    update public.workspace_credit_wallets set plan_id=plan.id,allowance=plan.credits,credit_interval=plan.credit_interval,
      balance=case when should_grant then plan.credits else least(balance,plan.credits) end,
      next_grant_at=case when plan.credit_interval='monthly' then current_period_end else least(daily_grant,current_period_end) end,
      updated_at=now() where workspace_id=target_workspace;
  else
    perform private.enforce_workspace_billing_state(target_workspace);
  end if;
  return true;
end;
$$;

create or replace function public.workspace_billing_snapshot(target_workspace uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare subscription public.workspace_subscriptions; entitlements jsonb; billing_state text;
begin
  if not private.workspace_permission(target_workspace,'billing',auth.uid()) then raise exception 'BILLING_FORBIDDEN'; end if;
  billing_state:=private.enforce_workspace_billing_state(target_workspace);
  select * into subscription from public.workspace_subscriptions where workspace_id=target_workspace;
  entitlements:=public.workspace_entitlement_snapshot(target_workspace);
  return entitlements||jsonb_build_object(
    'status',coalesce(subscription.status,'inactive'),'billing_state',billing_state,
    'customer_id',subscription.dodo_customer_id,'subscription_id',subscription.dodo_subscription_id,
    'current_period_start',subscription.current_period_start,'current_period_end',subscription.current_period_end,
    'cancel_at_period_end',coalesce(subscription.cancel_at_period_end,false),'grace_ends_at',subscription.grace_ends_at,
    'payment_verified_at',subscription.payment_verified_at,'last_reconciled_at',subscription.last_reconciled_at,
    'rollover',false
  );
end;
$$;

create or replace function public.workspace_credit_snapshot(target_workspace uuid,requested_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path='' as $$
declare wallet public.workspace_credit_wallets; subscription public.workspace_subscriptions;
  safe_timezone text:=coalesce(nullif(requested_timezone,''),'UTC'); billing_state text; next_reset timestamptz;
begin
  if not private.workspace_permission(target_workspace,'billing',auth.uid()) and not private.workspace_permission(target_workspace,'view_usage',auth.uid()) then raise exception 'BILLING_FORBIDDEN'; end if;
  begin perform now() at time zone safe_timezone; exception when invalid_parameter_value then safe_timezone:='UTC'; end;
  insert into public.workspace_credit_wallets(workspace_id,timezone,next_grant_at)
    values(target_workspace,safe_timezone,private.next_daily_credit_grant(safe_timezone)) on conflict do nothing;
  billing_state:=private.enforce_workspace_billing_state(target_workspace);
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  select * into subscription from public.workspace_subscriptions where workspace_id=target_workspace;
  if billing_state='active' and (wallet.plan_id='free' or wallet.credit_interval='daily')
    and (wallet.next_grant_at is null or now()>=wallet.next_grant_at) then
    next_reset:=private.next_daily_credit_grant(safe_timezone);
    if wallet.plan_id<>'free' then next_reset:=least(next_reset,subscription.current_period_end); end if;
    update public.workspace_credit_wallets set balance=allowance,timezone=safe_timezone,next_grant_at=next_reset,updated_at=now()
      where workspace_id=target_workspace returning * into wallet;
  end if;
  return jsonb_build_object('plan',wallet.plan_id,'total',wallet.allowance,'remaining',wallet.balance,
    'used',wallet.allowance-wallet.balance,'next_grant_at',wallet.next_grant_at,'credit_interval',wallet.credit_interval,
    'billing_state',billing_state,'grace_ends_at',subscription.grace_ends_at,'rollover',false,'workspace_id',target_workspace);
end;
$$;

create or replace function public.consume_workspace_credits(target_workspace uuid,usage_action text,usage_model text)
returns jsonb language plpgsql security definer set search_path='' as $$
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
$$;

revoke all on function public.enforce_subscription_grace_periods() from public,anon,authenticated;
grant execute on function public.enforce_subscription_grace_periods() to service_role;

create extension if not exists pg_cron with schema pg_catalog;
do $$ begin perform cron.unschedule('mythmind-enforce-subscription-grace'); exception when others then null; end $$;
select cron.schedule('mythmind-enforce-subscription-grace','*/15 * * * *','select public.enforce_subscription_grace_periods();');