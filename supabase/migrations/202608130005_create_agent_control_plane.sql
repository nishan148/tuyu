-- Per-user control and execution telemetry for MythMind's immutable server agents.
-- Agent definitions and prompts remain server-owned; this schema stores only state
-- and facts about calls that actually reached the model.

create table if not exists public.agent_user_states (
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_id text not null,
  state text not null default 'active' check (state in ('active', 'paused', 'deactivated')),
  total_runs integer not null default 0 check (total_runs >= 0),
  successful_runs integer not null default 0 check (successful_runs >= 0),
  failed_runs integer not null default 0 check (failed_runs >= 0),
  total_duration_ms bigint not null default 0 check (total_duration_ms >= 0),
  last_run_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, agent_id)
);

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  agent_id text not null,
  status text not null check (status in ('success', 'failed')),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists agent_runs_user_created_idx on public.agent_runs(user_id, created_at desc);
create index if not exists agent_runs_user_agent_idx on public.agent_runs(user_id, agent_id, created_at desc);

alter table public.agent_user_states enable row level security;
alter table public.agent_runs enable row level security;

drop policy if exists "agent_states_select_own" on public.agent_user_states;
create policy "agent_states_select_own" on public.agent_user_states for select using (user_id = auth.uid());
drop policy if exists "agent_runs_select_own" on public.agent_runs;
create policy "agent_runs_select_own" on public.agent_runs for select using (user_id = auth.uid());

revoke insert, update, delete, truncate on public.agent_user_states from anon, authenticated;
revoke insert, update, delete, truncate on public.agent_runs from anon, authenticated;

create or replace function public.ensure_agent_states()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.agent_user_states(user_id, agent_id)
  select auth.uid(), agent_id
  from unnest(array['ceo','research','ui_ux_design','finance','manager','developer','product','growth','sales','automation']::text[]) as catalog(agent_id)
  on conflict (user_id, agent_id) do nothing;
end;
$$;

create or replace function public.set_agent_state(target_agent_id text, requested_state text)
returns public.agent_user_states language plpgsql security definer set search_path = '' as $$
declare updated_state public.agent_user_states;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if target_agent_id not in ('ceo','research','ui_ux_design','finance','manager','developer','product','growth','sales','automation') then
    raise exception 'Unknown agent';
  end if;
  if requested_state not in ('active','paused','deactivated') then raise exception 'Invalid agent state'; end if;
  perform public.ensure_agent_states();
  update public.agent_user_states
  set state = requested_state, updated_at = now()
  where user_id = auth.uid() and agent_id = target_agent_id
  returning * into updated_state;
  return updated_state;
end;
$$;

create or replace function public.record_agent_run(
  target_agent_id text,
  run_request_id uuid,
  run_status text,
  run_duration_ms integer
)
returns public.agent_user_states language plpgsql security definer set search_path = '' as $$
declare updated_state public.agent_user_states;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if target_agent_id not in ('ceo','research','ui_ux_design','finance','manager','developer','product','growth','sales','automation') then
    raise exception 'Unknown agent';
  end if;
  if run_status not in ('success','failed') then raise exception 'Invalid run status'; end if;
  perform public.ensure_agent_states();
  insert into public.agent_runs(user_id, request_id, agent_id, status, duration_ms)
  values (auth.uid(), run_request_id, target_agent_id, run_status, greatest(coalesce(run_duration_ms, 0), 0));
  update public.agent_user_states
  set total_runs = total_runs + 1,
      successful_runs = successful_runs + case when run_status = 'success' then 1 else 0 end,
      failed_runs = failed_runs + case when run_status = 'failed' then 1 else 0 end,
      total_duration_ms = total_duration_ms + greatest(coalesce(run_duration_ms, 0), 0),
      last_run_at = now(),
      updated_at = now()
  where user_id = auth.uid() and agent_id = target_agent_id
  returning * into updated_state;
  return updated_state;
end;
$$;

grant execute on function public.ensure_agent_states() to authenticated;
grant execute on function public.set_agent_state(text,text) to authenticated;
grant execute on function public.record_agent_run(text,uuid,text,integer) to authenticated;
