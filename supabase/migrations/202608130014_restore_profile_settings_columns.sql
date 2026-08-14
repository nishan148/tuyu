-- The original settings migration used CREATE TABLE IF NOT EXISTS, so projects
-- where `profiles` already existed never received its later preference columns.
-- Email remains canonical in auth.users and is intentionally not duplicated here.

alter table public.profiles
  add column if not exists timezone text not null default 'UTC',
  add column if not exists country text not null default 'Global',
  add column if not exists role text not null default 'Builder',
  add column if not exists preferences jsonb not null default
    '{"product_updates":true,"usage_alerts":true,"reduced_motion":false}'::jsonb;

update public.profiles
set timezone = coalesce(nullif(timezone, ''), 'UTC'),
    country = coalesce(nullif(country, ''), 'Global'),
    role = coalesce(nullif(role, ''), 'Builder'),
    preferences = coalesce(
      preferences,
      '{"product_updates":true,"usage_alerts":true,"reduced_motion":false}'::jsonb
    );