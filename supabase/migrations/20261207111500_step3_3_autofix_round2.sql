-- 20261207111500_step3_3_autofix_round2.sql
-- Remediations from CodeRabbit PR #12 Round 2 review:
--   1. Add private last_gps_lat, last_gps_lng, last_gps_at columns on public.users
--      (service_role only) so travel checks always pair a baseline timestamp with
--      the exact coordinates from that same observation.
--   2. Update record_gps_heartbeat to persist optional fix coordinates into
--      users.last_gps_* (fenced by last_gps_at <= p_recorded_at).
--   3. Fix lock acquisition order in respond_to_connection_request('accept') so
--      the household-pair advisory lock is taken BEFORE locking the connection row.

-- ---------------------------------------------------------------------------
-- 1. Durable last_gps_* columns on public.users (no client grants)
-- ---------------------------------------------------------------------------
alter table public.users
  add column if not exists last_gps_lat double precision,
  add column if not exists last_gps_lng double precision,
  add column if not exists last_gps_at timestamptz;

-- Backfill existing users from their household's exact_current_geog + last_verified_at
-- only when they have no hometown_visit heartbeat (so last_verified_at matches SA).
update public.users u
set
  last_gps_lat = extensions.st_y(h.exact_current_geog::extensions.geometry),
  last_gps_lng = extensions.st_x(h.exact_current_geog::extensions.geometry),
  last_gps_at = u.last_verified_at
from public.households h
where h.id = u.household_id
  and u.last_verified_at is not null
  and u.last_gps_at is null
  and not exists (
    select 1
    from public.gps_heartbeats hb
    where hb.user_id = u.id
      and hb.heartbeat_type = 'hometown_visit'
  );

-- ---------------------------------------------------------------------------
-- 2. Update record_gps_heartbeat to persist baseline fix coordinates
-- ---------------------------------------------------------------------------
create or replace function public.record_gps_heartbeat(
  p_user_id uuid,
  p_household_id uuid,
  p_heartbeat_type text,
  p_distance_meters double precision,
  p_recorded_at timestamptz default now(),
  p_fix_lat double precision default null,
  p_fix_lng double precision default null
)
returns table (
  is_verified_local boolean,
  is_hometown_visit_verified boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hb_count int;
  v_min_ts timestamptz;
  v_max_ts timestamptz;
  v_is_verified_local boolean := false;
  v_is_hometown_visit_verified boolean := false;
begin
  if p_heartbeat_type not in ('san_antonio_local', 'hometown_visit') then
    raise exception 'Invalid heartbeat type';
  end if;

  insert into public.gps_heartbeats (
    user_id,
    household_id,
    heartbeat_type,
    distance_meters,
    recorded_at
  )
  values (
    p_user_id,
    p_household_id,
    p_heartbeat_type,
    p_distance_meters,
    p_recorded_at
  );

  update public.users u
  set
    last_verified_at = greatest(coalesce(u.last_verified_at, p_recorded_at), p_recorded_at),
    last_gps_lat = case
      when p_fix_lat is not null and p_fix_lng is not null
        and (u.last_gps_at is null or u.last_gps_at <= p_recorded_at)
      then p_fix_lat
      else u.last_gps_lat
    end,
    last_gps_lng = case
      when p_fix_lat is not null and p_fix_lng is not null
        and (u.last_gps_at is null or u.last_gps_at <= p_recorded_at)
      then p_fix_lng
      else u.last_gps_lng
    end,
    last_gps_at = case
      when p_fix_lat is not null and p_fix_lng is not null
        and (u.last_gps_at is null or u.last_gps_at <= p_recorded_at)
      then p_recorded_at
      else u.last_gps_at
    end
  where u.id = p_user_id;

  if p_heartbeat_type = 'san_antonio_local' then
    select count(*)::int, min(hb.recorded_at), max(hb.recorded_at)
    into v_hb_count, v_min_ts, v_max_ts
    from public.gps_heartbeats hb
    where hb.household_id = p_household_id
      and hb.heartbeat_type = 'san_antonio_local';

    if v_hb_count >= 2 and (v_max_ts - v_min_ts) >= interval '7 days' then
      update public.households h
      set is_verified_local = true,
          updated_at = now()
      where h.id = p_household_id
        and h.is_verified_local = false;
    end if;
  elsif p_heartbeat_type = 'hometown_visit' then
    update public.users u
    set is_hometown_visit_verified = true,
        hometown_visit_verified_at = coalesce(u.hometown_visit_verified_at, p_recorded_at)
    where u.id = p_user_id;
  end if;

  select h.is_verified_local, u.is_hometown_visit_verified
  into v_is_verified_local, v_is_hometown_visit_verified
  from public.users u
  join public.households h on h.id = u.household_id
  where u.id = p_user_id;

  return query select coalesce(v_is_verified_local, false), coalesce(v_is_hometown_visit_verified, false);
end;
$$;

revoke execute on function public.record_gps_heartbeat(uuid, uuid, text, double precision, timestamptz, double precision, double precision)
  from public, anon, authenticated;
grant execute on function public.record_gps_heartbeat(uuid, uuid, text, double precision, timestamptz, double precision, double precision)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3. respond_to_connection_request: acquire household-pair advisory lock
--    BEFORE locking the connections row (prevents deadlock with block_user)
-- ---------------------------------------------------------------------------
create or replace function public.respond_to_connection_request(
  p_connection_id uuid,
  p_action text
)
returns table (
  connection_id uuid,
  status public.connection_status_enum,
  responded_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_household_id uuid;
  v_caller_status public.account_status_enum;
  v_requester_id uuid;
  v_requester_household_id uuid;
  v_requester_status public.account_status_enum;
  v_next_status public.connection_status_enum;
  v_responded_at timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_action is null or p_action not in ('accept', 'decline') then
    raise exception 'Invalid connection action';
  end if;

  select u.household_id, u.status
  into v_caller_household_id, v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused') then
    raise exception 'Account must be active to respond to connection requests';
  end if;

  if p_action = 'decline' then
    select c.requester_id
    into v_requester_id
    from public.connections c
    where c.id = p_connection_id
      and c.recipient_id = v_uid
      and c.status = 'pending'
    for update;

    if v_requester_id is null then
      raise exception 'Pending connection request not found';
    end if;

    v_next_status := 'declined'::public.connection_status_enum;
  else
    -- Read candidate connection without locking to identify household pair first
    select c.requester_id
    into v_requester_id
    from public.connections c
    where c.id = p_connection_id
      and c.recipient_id = v_uid
      and c.status = 'pending';

    if v_requester_id is null then
      raise exception 'Pending connection request not found';
    end if;

    select u.household_id, u.status
    into v_requester_household_id, v_requester_status
    from public.users u
    where u.id = v_requester_id;

    if v_requester_status is null or v_requester_status not in ('active', 'paused') then
      raise exception 'Requester is not available';
    end if;

    -- Acquire household-pair advisory lock BEFORE locking the connection row
    perform pg_advisory_xact_lock(
      hashtextextended(
        'hh_pair:' || least(v_caller_household_id, v_requester_household_id)::text
        || ':' || greatest(v_caller_household_id, v_requester_household_id)::text,
        0
      )
    );

    -- Now lock the connection row and recheck it is still pending for this recipient
    perform 1
    from public.connections c
    where c.id = p_connection_id
      and c.recipient_id = v_uid
      and c.status = 'pending'
    for update;

    if not found then
      raise exception 'Pending connection request not found';
    end if;

    if exists (
      select 1
      from public.connections blk
      join public.users u1 on u1.household_id = v_caller_household_id
      join public.users u2 on u2.household_id = v_requester_household_id
      where blk.status = 'blocked'
        and (
          (blk.requester_id = u1.id and blk.recipient_id = u2.id)
          or (blk.requester_id = u2.id and blk.recipient_id = u1.id)
        )
    ) then
      raise exception 'Connection blocked';
    end if;

    v_next_status := 'accepted'::public.connection_status_enum;
  end if;

  update public.connections c
  set status = v_next_status,
      responded_at = v_responded_at
  where c.id = p_connection_id;

  return query select p_connection_id, v_next_status, v_responded_at;
end;
$$;

revoke execute on function public.respond_to_connection_request(uuid, text) from public, anon;
grant execute on function public.respond_to_connection_request(uuid, text) to authenticated;
