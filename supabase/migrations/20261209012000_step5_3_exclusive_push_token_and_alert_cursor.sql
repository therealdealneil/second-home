-- 20261209012000_step5_3_exclusive_push_token_and_alert_cursor.sql
-- 1. Enforce exclusive ownership of each Expo push token (one user per device token).
-- 2. Persist F-14 match-alert batch cursor progress and separate failed-delivery retries.

-- Keep only the most recently updated row per expo_push_token before adding uniqueness.
delete from public.device_push_tokens d
using (
  select id
  from (
    select
      id,
      row_number() over (
        partition by expo_push_token
        order by updated_at desc, created_at desc, id desc
      ) as rn
    from public.device_push_tokens
  ) ranked
  where ranked.rn > 1
) dupes
where d.id = dupes.id;

alter table public.device_push_tokens
  drop constraint if exists device_push_tokens_user_id_expo_push_token_key;

alter table public.device_push_tokens
  add constraint device_push_tokens_expo_push_token_key unique (expo_push_token);

create or replace function public.register_device_push_token(
  p_expo_push_token text,
  p_platform text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_platform not in ('ios', 'android') then
    raise exception 'Invalid push platform.' using errcode = '22023';
  end if;

  if p_expo_push_token is null or length(trim(p_expo_push_token)) = 0 then
    raise exception 'Invalid Expo push token.' using errcode = '22023';
  end if;

  insert into public.device_push_tokens (user_id, expo_push_token, platform, updated_at)
  values (v_user_id, p_expo_push_token, p_platform, now())
  on conflict (expo_push_token)
  do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
    updated_at = now();
end;
$$;

revoke all on function public.register_device_push_token(text, text) from public, anon;
grant execute on function public.register_device_push_token(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Persistent match-alert dispatch cursor state (service_role only)
-- ---------------------------------------------------------------------------
create table public.match_alert_dispatch_state (
  trigger_household_id uuid primary key references public.households (id) on delete cascade,
  last_cursor_user_id uuid,
  primary_completed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.match_alert_dispatch_state enable row level security;

revoke all on public.match_alert_dispatch_state from public, anon, authenticated;
grant all on public.match_alert_dispatch_state to service_role;

drop function if exists public.find_whatsapp_match_alert_recipients(uuid, uuid);

create or replace function public.find_whatsapp_match_alert_recipients(
  p_household_id uuid,
  p_after_user_id uuid default null,
  p_retry_failed boolean default false
)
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
  trigger_hometowns as (
    select distinct
      lower(u.hometown_name) as hometown_name_norm,
      u.hometown_district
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
  join trigger_hometowns th
    on th.hometown_name_norm = lower(r.hometown_name)
    and th.hometown_district = r.hometown_district
  where r.status = 'active'
    and (p_after_user_id is null or r.id > p_after_user_id)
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
    and (
      (
        not p_retry_failed
        and not exists (
          select 1
          from public.match_alert_deliveries d
          where d.recipient_user_id = r.id
            and d.trigger_household_id = t.id
        )
      )
      or (
        p_retry_failed
        and exists (
          select 1
          from public.match_alert_deliveries d
          where d.recipient_user_id = r.id
            and d.trigger_household_id = t.id
            and d.status = 'failed'
        )
        and not exists (
          select 1
          from public.match_alert_deliveries d
          where d.recipient_user_id = r.id
            and d.trigger_household_id = t.id
            and d.status = 'sent'
        )
      )
    )
  order by r.id asc
  limit 100;
$$;

revoke all on function public.find_whatsapp_match_alert_recipients(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.find_whatsapp_match_alert_recipients(uuid, uuid, boolean)
  to service_role;
