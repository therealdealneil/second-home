-- 20261209011000_step5_3_paginated_match_alerts.sql
-- Add stable keyset cursor pagination (p_after_user_id) while retaining LIMIT 100,
-- and only exclude recipients whose match alert delivery already succeeded ('sent')
-- so failed or unfinished batches can be safely retried.

drop function if exists public.find_whatsapp_match_alert_recipients(uuid);

create or replace function public.find_whatsapp_match_alert_recipients(
  p_household_id uuid,
  p_after_user_id uuid default null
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
    and not exists (
      select 1
      from public.match_alert_deliveries d
      where d.recipient_user_id = r.id
        and d.trigger_household_id = t.id
        and d.status = 'sent'
    )
  order by r.id asc
  limit 100;
$$;

revoke all on function public.find_whatsapp_match_alert_recipients(uuid, uuid) from public, anon, authenticated;
grant execute on function public.find_whatsapp_match_alert_recipients(uuid, uuid) to service_role;
