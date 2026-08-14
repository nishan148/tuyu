-- Dodo Payments subscriptions and server-enforced workspace entitlements.

create table if not exists public.billing_plans (
  id text primary key check (id in ('free','hustler','pro','team','startup')),
  name text not null,
  dodo_product_id text unique,
  credits integer not null check (credits > 0),
  credit_interval text not null check (credit_interval in ('daily','monthly')),
  attachment_limit integer not null check (attachment_limit > 0),
  team_limit integer not null check (team_limit >= 0),
  members_per_team integer check (members_per_team is null or members_per_team >= 0),
  beta_models boolean not null default false,
  priority_support boolean not null default false
);

insert into public.billing_plans(id,name,dodo_product_id,credits,credit_interval,attachment_limit,team_limit,members_per_team,beta_models,priority_support)
values
  ('free','Free',null,100,'daily',5,0,0,false,false),
  ('hustler','Hustler','pdt_0NkRn9CnXNfBxpxDccwWj',300,'daily',5,2,10,false,false),
  ('pro','Pro','pdt_0NkS7mBTh4wRNppsp4xtB',10000,'monthly',10,5,20,false,false),
  ('team','Team','pdt_0NkS8QGbxlH5otC5D6u6w',40000,'monthly',15,10,null,true,false),
  ('startup','Startup','pdt_0NkS95h17g0752NqQfCJx',100000,'monthly',20,20,null,true,true)
on conflict(id) do update set
  name=excluded.name,dodo_product_id=excluded.dodo_product_id,credits=excluded.credits,
  credit_interval=excluded.credit_interval,attachment_limit=excluded.attachment_limit,
  team_limit=excluded.team_limit,members_per_team=excluded.members_per_team,
  beta_models=excluded.beta_models,priority_support=excluded.priority_support;

alter table public.workspace_credit_wallets drop constraint if exists workspace_credit_wallets_plan_id_check;
alter table public.workspace_credit_wallets add column if not exists credit_interval text not null default 'daily';
alter table public.workspace_credit_wallets add constraint workspace_credit_wallets_plan_id_check
  check (plan_id in ('free','hustler','pro','team','startup')) not valid;
alter table public.workspace_credit_wallets add constraint workspace_credit_wallets_credit_interval_check
  check (credit_interval in ('daily','monthly')) not valid;

update public.workspace_credit_wallets
set plan_id='free',allowance=100,balance=least(balance,100),credit_interval='daily'
where plan_id not in ('free','hustler','pro','team','startup');

alter table public.workspace_credit_wallets alter column plan_id set default 'free';
alter table public.workspace_credit_wallets alter column allowance set default 100;
alter table public.workspace_credit_wallets alter column balance set default 100;
alter table public.workspace_credit_wallets validate constraint workspace_credit_wallets_plan_id_check;
alter table public.workspace_credit_wallets validate constraint workspace_credit_wallets_credit_interval_check;

create table if not exists public.workspace_subscriptions (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  dodo_subscription_id text unique,
  dodo_customer_id text,
  dodo_product_id text,
  plan_id text not null default 'free' references public.billing_plans(id),
  status text not null default 'inactive',
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_webhook_events (
  event_id text primary key,
  event_type text not null,
  workspace_id uuid references public.workspaces(id) on delete set null,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

insert into public.workspace_subscriptions(workspace_id)
select id from public.workspaces on conflict(workspace_id) do nothing;

create or replace function private.workspace_plan(target_workspace uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select plan_id from public.workspace_credit_wallets where workspace_id=target_workspace),'free');
$$;

create or replace function private.workspace_plan_entitlements(target_workspace uuid)
returns public.billing_plans language sql stable security definer set search_path = '' as $$
  select plans.* from public.billing_plans plans where plans.id=private.workspace_plan(target_workspace);
$$;

create or replace function public.workspace_entitlement_snapshot(target_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare plan public.billing_plans;
begin
  if private.workspace_role(target_workspace,auth.uid()) is null then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
  plan:=private.workspace_plan_entitlements(target_workspace);
  return jsonb_build_object(
    'plan',plan.id,'name',plan.name,'credits',plan.credits,'credit_interval',plan.credit_interval,
    'attachment_limit',plan.attachment_limit,'team_limit',plan.team_limit,
    'members_per_team',plan.members_per_team,'beta_models',plan.beta_models,
    'priority_support',plan.priority_support
  );
end;
$$;

create or replace function public.workspace_billing_snapshot(target_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare subscription public.workspace_subscriptions; entitlements jsonb;
begin
  if not private.workspace_permission(target_workspace,'billing',auth.uid()) then raise exception 'BILLING_FORBIDDEN'; end if;
  select * into subscription from public.workspace_subscriptions where workspace_id=target_workspace;
  entitlements:=public.workspace_entitlement_snapshot(target_workspace);
  return entitlements || jsonb_build_object(
    'status',coalesce(subscription.status,'inactive'),
    'customer_id',subscription.dodo_customer_id,
    'subscription_id',subscription.dodo_subscription_id,
    'current_period_start',subscription.current_period_start,
    'current_period_end',subscription.current_period_end,
    'cancel_at_period_end',coalesce(subscription.cancel_at_period_end,false)
  );
end;
$$;

create or replace function public.apply_dodo_subscription_event(
  webhook_event_id text,webhook_event_type text,target_workspace uuid,
  dodo_subscription_id text,dodo_customer_id text,dodo_product_id text,
  subscription_status text,plan_identifier text,current_period_start timestamptz,
  current_period_end timestamptz,cancel_at_period_end boolean,event_payload jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare plan public.billing_plans; wallet public.workspace_credit_wallets; should_reset boolean;
begin
  if webhook_event_id is null or trim(webhook_event_id)='' then raise exception 'WEBHOOK_EVENT_ID_REQUIRED'; end if;
  select * into plan from public.billing_plans where id=plan_identifier;
  if plan.id is null then raise exception 'UNKNOWN_BILLING_PLAN'; end if;
  if plan.id<>'free' and plan.dodo_product_id is distinct from dodo_product_id then raise exception 'PRODUCT_PLAN_MISMATCH'; end if;
  if not exists(select 1 from public.workspaces where id=target_workspace) then raise exception 'WORKSPACE_NOT_FOUND'; end if;

  insert into public.billing_webhook_events(event_id,event_type,workspace_id,payload)
  values(webhook_event_id,webhook_event_type,target_workspace,coalesce(event_payload,'{}'::jsonb))
  on conflict(event_id) do nothing;
  if not found then return false; end if;

  insert into public.workspace_subscriptions(
    workspace_id,dodo_subscription_id,dodo_customer_id,dodo_product_id,plan_id,status,
    current_period_start,current_period_end,cancel_at_period_end
  ) values(
    target_workspace,dodo_subscription_id,dodo_customer_id,dodo_product_id,plan.id,subscription_status,
    current_period_start,current_period_end,coalesce(cancel_at_period_end,false)
  ) on conflict(workspace_id) do update set
    dodo_subscription_id=excluded.dodo_subscription_id,dodo_customer_id=coalesce(excluded.dodo_customer_id,public.workspace_subscriptions.dodo_customer_id),
    dodo_product_id=excluded.dodo_product_id,plan_id=excluded.plan_id,status=excluded.status,
    current_period_start=excluded.current_period_start,current_period_end=excluded.current_period_end,
    cancel_at_period_end=excluded.cancel_at_period_end,updated_at=now();

  insert into public.workspace_credit_wallets(workspace_id,plan_id,allowance,balance,credit_interval)
  values(target_workspace,plan.id,plan.credits,plan.credits,plan.credit_interval)
  on conflict(workspace_id) do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  should_reset:=webhook_event_type in ('subscription.active','subscription.renewed','subscription.plan_changed')
    or wallet.plan_id is distinct from plan.id;
  update public.workspace_credit_wallets set
    plan_id=plan.id,allowance=plan.credits,credit_interval=plan.credit_interval,
    balance=case when should_reset then plan.credits else least(balance,plan.credits) end,
    next_grant_at=case when plan.credit_interval='monthly'
      then coalesce(current_period_end,now()+interval '1 month')
      else (((now() at time zone coalesce(nullif(wallet.timezone,''),'UTC'))::date+1)::timestamp at time zone coalesce(nullif(wallet.timezone,''),'UTC')) end,
    updated_at=now()
  where workspace_id=target_workspace;
  return true;
end;
$$;

create or replace function public.workspace_credit_snapshot(target_workspace uuid,requested_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.workspace_credit_wallets; safe_timezone text:=coalesce(nullif(requested_timezone,''),'UTC'); next_reset timestamptz;
begin
  if not private.workspace_permission(target_workspace,'billing',auth.uid()) and not private.workspace_permission(target_workspace,'view_usage',auth.uid()) then raise exception 'BILLING_FORBIDDEN'; end if;
  begin perform now() at time zone safe_timezone; exception when invalid_parameter_value then safe_timezone:='UTC'; end;
  insert into public.workspace_credit_wallets(workspace_id,timezone,next_grant_at)
    values(target_workspace,safe_timezone,(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone)) on conflict do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  if wallet.next_grant_at is null or now()>=wallet.next_grant_at then
    next_reset:=case when wallet.credit_interval='monthly'
      then greatest(now(),coalesce(wallet.next_grant_at,now()))+interval '1 month'
      else (((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone) end;
    update public.workspace_credit_wallets set balance=allowance,timezone=safe_timezone,next_grant_at=next_reset,updated_at=now()
      where workspace_id=target_workspace returning * into wallet;
  end if;
  return jsonb_build_object('plan',wallet.plan_id,'total',wallet.allowance,'remaining',wallet.balance,
    'used',wallet.allowance-wallet.balance,'next_grant_at',wallet.next_grant_at,'credit_interval',wallet.credit_interval,
    'workspace_id',target_workspace);
end;
$$;

create or replace function public.consume_workspace_credits(target_workspace uuid,usage_action text,usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.workspace_credit_wallets; plan public.billing_plans; debit integer; new_balance integer; safe_timezone text; next_reset timestamptz;
begin
  if not private.workspace_permission(target_workspace,'send_chat_messages',auth.uid()) then raise exception 'CHAT_FORBIDDEN'; end if;
  debit:=case usage_action when 'Agent run' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
  insert into public.workspace_credit_wallets(workspace_id) values(target_workspace) on conflict do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  plan:=private.workspace_plan_entitlements(target_workspace);
  if usage_model ~* '(beta|pre[- ]?launch)' and not plan.beta_models then raise exception 'MODEL_REQUIRES_UPGRADE'; end if;
  safe_timezone:=coalesce(nullif(wallet.timezone,''),'UTC');
  if wallet.next_grant_at is null or now()>=wallet.next_grant_at then
    next_reset:=case when wallet.credit_interval='monthly'
      then greatest(now(),coalesce(wallet.next_grant_at,now()))+interval '1 month'
      else (((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone) end;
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
      'used',wallet.allowance-new_balance,'next_grant_at',wallet.next_grant_at,'credit_interval',wallet.credit_interval,'workspace_id',target_workspace);
  end if;
  return jsonb_build_object('restricted',true,'workspace_id',target_workspace);
end;
$$;

create or replace function public.create_workspace_team(target_workspace uuid,team_name text,team_description text default '',team_permissions jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare team_id uuid; plan public.billing_plans;
begin
  if not private.workspace_permission(target_workspace,'manage_teams',auth.uid()) then raise exception 'TEAM_MANAGEMENT_FORBIDDEN'; end if;
  if char_length(trim(team_name)) not between 1 and 80 then raise exception 'INVALID_TEAM_NAME'; end if;
  plan:=private.workspace_plan_entitlements(target_workspace);
  if (select count(*) from public.workspace_teams where workspace_id=target_workspace)>=plan.team_limit then raise exception 'PLAN_TEAM_LIMIT_REACHED'; end if;
  insert into public.workspace_teams(workspace_id,name,description,created_by,permissions)
  values(target_workspace,trim(team_name),coalesce(trim(team_description),''),auth.uid(),jsonb_build_object(
    'chat',coalesce((team_permissions->>'chat')::boolean,false),'billing',coalesce((team_permissions->>'billing')::boolean,false),
    'agents',coalesce((team_permissions->>'agents')::boolean,false),'integrations',coalesce((team_permissions->>'integrations')::boolean,false),
    'send_chat_messages',coalesce((team_permissions->>'send_chat_messages')::boolean,false),'settings',coalesce((team_permissions->>'settings')::boolean,false)
  )) returning id into team_id;
  return team_id;
end;
$$;

create or replace function public.set_workspace_team_members(target_team uuid,target_members uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare workspace_id_value uuid; plan public.billing_plans; requested_count integer;
begin
  select workspace_id into workspace_id_value from public.workspace_teams where id=target_team;
  if workspace_id_value is null then raise exception 'TEAM_NOT_FOUND'; end if;
  if not private.workspace_permission(workspace_id_value,'manage_teams',auth.uid()) then raise exception 'TEAM_MANAGEMENT_FORBIDDEN'; end if;
  if exists(select 1 from unnest(coalesce(target_members,'{}'::uuid[])) member_id where not exists(select 1 from public.workspace_members where workspace_id=workspace_id_value and user_id=member_id)) then raise exception 'TEAM_MEMBER_NOT_IN_WORKSPACE'; end if;
  plan:=private.workspace_plan_entitlements(workspace_id_value);
  requested_count:=(select count(distinct member_id) from unnest(coalesce(target_members,'{}'::uuid[])) member_id);
  if plan.members_per_team is not null and requested_count>plan.members_per_team then raise exception 'PLAN_TEAM_MEMBER_LIMIT_REACHED'; end if;
  delete from public.workspace_team_members where team_id=target_team;
  insert into public.workspace_team_members(team_id,user_id) select target_team,member_id from unnest(coalesce(target_members,'{}'::uuid[])) member_id group by member_id;
end;
$$;

create or replace function public.set_workspace_member_teams(target_workspace uuid,target_user uuid,target_teams uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare plan public.billing_plans;
begin
  if not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  if private.workspace_role(target_workspace,target_user) is null then raise exception 'MEMBER_NOT_FOUND'; end if;
  if private.workspace_role(target_workspace,target_user)='owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  if exists(select 1 from unnest(coalesce(target_teams,'{}'::uuid[])) team_id where not exists(select 1 from public.workspace_teams where id=team_id and workspace_id=target_workspace)) then raise exception 'TEAM_NOT_IN_WORKSPACE'; end if;
  plan:=private.workspace_plan_entitlements(target_workspace);
  if plan.members_per_team is not null and exists(
    select 1 from unnest(coalesce(target_teams,'{}'::uuid[])) team_id
    where (select count(*) from public.workspace_team_members where workspace_team_members.team_id=team_id and user_id<>target_user)>=plan.members_per_team
  ) then raise exception 'PLAN_TEAM_MEMBER_LIMIT_REACHED'; end if;
  delete from public.workspace_team_members tm using public.workspace_teams team
    where tm.team_id=team.id and team.workspace_id=target_workspace and tm.user_id=target_user;
  insert into public.workspace_team_members(team_id,user_id)
    select team_id,target_user from unnest(coalesce(target_teams,'{}'::uuid[])) team_id group by team_id;
end;
$$;

create or replace function private.enforce_message_attachment_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_workspace uuid; attachment_limit integer;
begin
  select conversations.workspace_id into target_workspace
  from public.messages join public.conversations on conversations.id=messages.conversation_id
  where messages.id=new.message_id;
  if target_workspace is null then attachment_limit:=3;
  else select plans.attachment_limit into attachment_limit from public.billing_plans plans where plans.id=private.workspace_plan(target_workspace); end if;
  if (select count(*) from public.message_attachments where message_id=new.message_id)>=coalesce(attachment_limit,3) then raise exception 'PLAN_ATTACHMENT_LIMIT_REACHED'; end if;
  return new;
end;
$$;

drop trigger if exists enforce_message_attachment_limit on public.message_attachments;
create trigger enforce_message_attachment_limit before insert on public.message_attachments
for each row execute function private.enforce_message_attachment_limit();

alter table public.billing_plans enable row level security;
alter table public.workspace_subscriptions enable row level security;
alter table public.billing_webhook_events enable row level security;
create policy "billing_plans_read" on public.billing_plans for select to authenticated using (true);
create policy "workspace_subscription_billing_read" on public.workspace_subscriptions for select to authenticated
  using (private.workspace_permission(workspace_id,'billing',(select auth.uid())));

revoke all on public.billing_webhook_events from public,anon,authenticated;
revoke insert,update,delete on public.billing_plans,public.workspace_subscriptions from public,anon,authenticated;
grant select on public.billing_plans,public.workspace_subscriptions to authenticated;
revoke all on function public.apply_dodo_subscription_event(text,text,uuid,text,text,text,text,text,timestamptz,timestamptz,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.apply_dodo_subscription_event(text,text,uuid,text,text,text,text,text,timestamptz,timestamptz,boolean,jsonb) to service_role;
revoke all on function public.workspace_entitlement_snapshot(uuid),public.workspace_billing_snapshot(uuid) from public,anon;
grant execute on function public.workspace_entitlement_snapshot(uuid),public.workspace_billing_snapshot(uuid) to authenticated;

alter table public.workspace_subscriptions replica identity full;
do $$ begin alter publication supabase_realtime add table public.workspace_subscriptions; exception when duplicate_object then null; end $$;
