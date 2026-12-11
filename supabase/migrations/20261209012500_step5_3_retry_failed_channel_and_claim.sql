-- 20261209012500_step5_3_retry_failed_channel_and_claim.sql
-- 1. Add household-level dispatch lock columns + claim/release RPCs on match_alert_dispatch_state.
-- 2. Allow p_retry_failed = true to retry a failed channel even when another channel succeeded.

alter table public.match_alert_dispatch_state
  add column if not exists locked_until timestamptz,
  add column if not exists lock_owner text;

create or replace function public.claim_match_alert_dispatch(
  p_household_id uuid,
  p_lock_owner text,
  p_ttl_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner text;
begin
  insert into public.match_alert_dispatch_state (
    trigger_household_id,
    locked_until,
    lock_owner,
    updated_at
  )
  values (
    p_household_id,
    now() + make_interval(secs => greatest(p_ttl_seconds, 10)),
    p_lock_owner,
    now()
  )
  on conflict (trigger_household_id) do update
  set
    locked_until = now() + make_interval(secs => greatest(p_ttl_seconds, 10)),
    lock_owner = excluded.lock_owner,
    updated_at = now()
  where public.match_alert_dispatch_state.locked_until is null
     or public.match_alert_dispatch_state.locked_until < now()
     or public.match_alert_dispatch_state.lock_owner = excluded.lock_owner
  returning lock_owner into v_owner;

  return v_owner = p_lock_owner;
end;
$$;

create or replace function public.release_match_alert_dispatch(
  p_household_id uuid,
  p_lock_owner text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.match_alert_dispatch_state
  set
    locked_until = null,
    lock_owner = null,
    updated_at = now()
  where trigger_household_id = p_household_id
    and lock_owner = p_lock_owner;
$$;

revoke all on function public.claim_match_alert_dispatch(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_match_alert_dispatch(uuid, text, integer) to service_role;

revoke all on function public.release_match_alert_dispatch(uuid, text) from public, anon, authenticated;
grant execute on function public.release_match_alert_dispatch(uuid, text) to service_role;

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
      )
    )
  order by r.id asc
  limit 100;
$$;

revoke all on function public.find_whatsapp_match_alert_recipients(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.find_whatsapp_match_alert_recipients(uuid, uuid, boolean)
  to service_role;
