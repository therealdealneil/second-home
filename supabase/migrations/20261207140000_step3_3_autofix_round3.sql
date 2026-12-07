-- 20261207140000_step3_3_autofix_round3.sql
-- Remediations from CodeRabbit PR #12 Round 3 review:
--   1. Initialize users.last_gps_lat, last_gps_lng, last_gps_at in create_household_with_admin.
--   2. Drop the 7-arg public.record_gps_heartbeat overload (preventing PostgREST PGRST203
--      ambiguity against the 5-arg signature) and expose it as public.record_gps_heartbeat_v2.
--   3. Recheck requester availability after acquiring the connection row lock in
--      respond_to_connection_request('accept').

-- ---------------------------------------------------------------------------
-- 1. Initialize last_gps_* in create_household_with_admin
-- ---------------------------------------------------------------------------
create or replace function public.create_household_with_admin(
  p_display_label text,
  p_life_stage public.life_stage_enum,
  p_exact_lng double precision,
  p_exact_lat double precision,
  p_public_lng double precision,
  p_public_lat double precision,
  p_h3_index_res7 text,
  p_neighborhood_name text,
  p_user_id uuid,
  p_first_name text,
  p_avatar_url text,
  p_phone_e164 text,
  p_age_bracket public.age_bracket_enum,
  p_hometown_name text,
  p_hometown_district text,
  p_hometown_lng double precision,
  p_hometown_lat double precision,
  p_interests text[],
  p_status public.account_status_enum,
  p_whatsapp_alerts_opt_in boolean,
  p_last_verified_at timestamptz
)
returns table (
  id uuid,
  display_label text,
  life_stage public.life_stage_enum,
  h3_index_res7 text,
  neighborhood_name text,
  invite_code text,
  is_verified_local boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household_id uuid;
  v_display_label text;
  v_life_stage public.life_stage_enum;
  v_h3 text;
  v_neighborhood text;
  v_invite_code text;
  v_verified boolean;
  v_attempt int := 0;
  v_constraint text;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.households (
        display_label,
        life_stage,
        exact_current_geog,
        public_current_geog,
        h3_index_res7,
        neighborhood_name,
        invite_code
      )
      values (
        p_display_label,
        p_life_stage,
        extensions.st_setsrid(extensions.st_makepoint(p_exact_lng, p_exact_lat), 4326)::extensions.geography,
        extensions.st_setsrid(extensions.st_makepoint(p_public_lng, p_public_lat), 4326)::extensions.geography,
        p_h3_index_res7,
        p_neighborhood_name,
        encode(extensions.gen_random_bytes(6), 'hex')
      )
      returning
        households.id,
        households.display_label,
        households.life_stage,
        households.h3_index_res7,
        households.neighborhood_name,
        households.invite_code,
        households.is_verified_local
      into
        v_household_id,
        v_display_label,
        v_life_stage,
        v_h3,
        v_neighborhood,
        v_invite_code,
        v_verified;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'households_invite_code_key' and v_attempt < 5 then
        continue;
      end if;
      raise;
    end;
  end loop;

  insert into public.users (
    id,
    household_id,
    is_household_admin,
    first_name,
    avatar_url,
    phone_e164,
    age_bracket,
    hometown_name,
    hometown_district,
    hometown_geog,
    interests,
    status,
    whatsapp_alerts_opt_in,
    last_verified_at,
    last_gps_lat,
    last_gps_lng,
    last_gps_at
  )
  values (
    p_user_id,
    v_household_id,
    true,
    p_first_name,
    p_avatar_url,
    p_phone_e164,
    p_age_bracket,
    p_hometown_name,
    p_hometown_district,
    extensions.st_setsrid(extensions.st_makepoint(p_hometown_lng, p_hometown_lat), 4326)::extensions.geography,
    coalesce(p_interests, '{}'),
    p_status,
    coalesce(p_whatsapp_alerts_opt_in, false),
    p_last_verified_at,
    p_exact_lat,
    p_exact_lng,
    p_last_verified_at
  );

  return query select
    v_household_id,
    v_display_label,
    v_life_stage,
    v_h3,
    v_neighborhood,
    v_invite_code,
    v_verified;
end;
$$;

revoke execute on function public.create_household_with_admin(
  text, public.life_stage_enum, double precision, double precision,
  double precision, double precision, text, text, uuid, text, text,
  text, public.age_bracket_enum, text, text, double precision,
  double precision, text[], public.account_status_enum, boolean, timestamptz
) from public, anon, authenticated;

grant execute on function public.create_household_with_admin(
  text, public.life_stage_enum, double precision, double precision,
  double precision, double precision, text, text, uuid, text, text,
  text, public.age_bracket_enum, text, text, double precision,
  double precision, text[], public.account_status_enum, boolean, timestamptz
) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Disambiguate record_gps_heartbeat: drop 7-arg overload, create _v2
-- ---------------------------------------------------------------------------
drop function if exists public.record_gps_heartbeat(
  uuid, uuid, text, double precision, timestamptz, double precision, double precision
);

create or replace function public.record_gps_heartbeat_v2(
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

revoke execute on function public.record_gps_heartbeat_v2(
  uuid, uuid, text, double precision, timestamptz, double precision, double precision
) from public, anon, authenticated;
grant execute on function public.record_gps_heartbeat_v2(
  uuid, uuid, text, double precision, timestamptz, double precision, double precision
) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Recheck requester availability after row lock in respond_to_connection_request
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

    perform pg_advisory_xact_lock(
      hashtextextended(
        'hh_pair:' || least(v_caller_household_id, v_requester_household_id)::text
        || ':' || greatest(v_caller_household_id, v_requester_household_id)::text,
        0
      )
    );

    perform 1
    from public.connections c
    where c.id = p_connection_id
      and c.recipient_id = v_uid
      and c.status = 'pending'
    for update;

    if not found then
      raise exception 'Pending connection request not found';
    end if;

    -- Recheck requester availability after acquiring row lock
    select u.status
    into v_requester_status
    from public.users u
    where u.id = v_requester_id;

    if v_requester_status is null or v_requester_status not in ('active', 'paused') then
      raise exception 'Requester is not available';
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
