-- 20261209010000_step5_3_push_tokens_and_alerts.sql
-- Step 5.3: Push notification device tokens and F-14 WhatsApp match alert delivery tracking.

-- ---------------------------------------------------------------------------
-- 1. device_push_tokens (client-owned Expo Push Tokens)
-- ---------------------------------------------------------------------------
create table public.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  expo_push_token text not null,
  platform text not null check (platform in ('ios', 'android')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, expo_push_token)
);

create index idx_device_push_tokens_user_id on public.device_push_tokens (user_id);

alter table public.device_push_tokens enable row level security;

revoke all on public.device_push_tokens from public, anon, authenticated;
grant select (id, user_id, expo_push_token, platform, created_at, updated_at)
  on public.device_push_tokens to authenticated;
grant insert (user_id, expo_push_token, platform, updated_at)
  on public.device_push_tokens to authenticated;
grant update (user_id, expo_push_token, platform, updated_at)
  on public.device_push_tokens to authenticated;
grant delete on public.device_push_tokens to authenticated;
grant all on public.device_push_tokens to service_role;

create policy "Users can view own push tokens"
  on public.device_push_tokens for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own push tokens"
  on public.device_push_tokens for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own push tokens"
  on public.device_push_tokens for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own push tokens"
  on public.device_push_tokens for delete
  to authenticated
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2. match_alert_deliveries (server-side idempotency log for F-14 alerts)
-- ---------------------------------------------------------------------------
create table public.match_alert_deliveries (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.users (id) on delete cascade,
  trigger_household_id uuid not null references public.households (id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'push')),
  status text not null check (status in ('sent', 'skipped', 'failed')),
  created_at timestamptz not null default now(),
  unique (recipient_user_id, trigger_household_id, channel)
);

create index idx_match_alert_deliveries_trigger
  on public.match_alert_deliveries (trigger_household_id);

alter table public.match_alert_deliveries enable row level security;

revoke all on public.match_alert_deliveries from public, anon, authenticated;
grant all on public.match_alert_deliveries to service_role;

-- ---------------------------------------------------------------------------
-- 3. find_whatsapp_match_alert_recipients (service_role ONLY — returns phone_e164)
-- ---------------------------------------------------------------------------
create or replace function public.find_whatsapp_match_alert_recipients(p_household_id uuid)
returns table (
  user_id uuid,
  first_name text,
  phone_e164 text,
  whatsapp_alerts_opt_in boolean,
  hometown_district text,
  neighborhood_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with trigger_hh as (
    select
      h.id,
      h.public_current_geog,
      coalesce(h.neighborhood_name, 'San Antonio') as neighborhood_name
    from public.households h
    where h.id = p_household_id
  ),
  trigger_districts as (
    select distinct u.hometown_district
    from public.users u
    where u.household_id = p_household_id
      and u.status = 'active'
  )
  select
    r.id as user_id,
    r.first_name,
    r.phone_e164,
    r.whatsapp_alerts_opt_in,
    r.hometown_district,
    t.neighborhood_name
  from trigger_hh t
  join public.households rh on rh.id <> t.id
  join public.users r on r.household_id = rh.id
  join trigger_districts td on td.hometown_district = r.hometown_district
  where r.status = 'active'
    and extensions.st_dwithin(rh.public_current_geog, t.public_current_geog, 16093.44)
    and not exists (
      select 1
      from public.connections c
      join public.users tu on tu.household_id = t.id
      where c.status = 'blocked'
        and (
          (c.requester_id = r.id and c.recipient_id = tu.id)
          or (c.requester_id = tu.id and c.recipient_id = r.id)
        )
    )
    and not exists (
      select 1
      from public.match_alert_deliveries d
      where d.recipient_user_id = r.id
        and d.trigger_household_id = t.id
    )
  limit 100;
$$;

revoke all on function public.find_whatsapp_match_alert_recipients(uuid) from public, anon, authenticated;
grant execute on function public.find_whatsapp_match_alert_recipients(uuid) to service_role;
