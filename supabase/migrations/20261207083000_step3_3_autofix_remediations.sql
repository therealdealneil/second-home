-- 20261207083000_step3_3_autofix_remediations.sql
-- Remediations from CodeRabbit PR #12 review:
--   1. Durable pin_locked_until column on public.users (private, service_role only).
--   2. Serialize trg_auto_quarantine_reported_user with FOR NO KEY UPDATE on target user.
--   3. Reject NULL p_action in respond_to_connection_request; serialize accept vs block_user
--      with a shared household-pair advisory lock.
--   4. Reject NULL p_enabled in set_ghost_mode.
--   5. Use ON CONFLICT ON CONSTRAINT in vouch_for_user to avoid PG 17 OUT-param ambiguity.
--   6. Compute total_count and nearby_2mi_count before LIMIT 100 in get_blurred_match_preview.

-- ---------------------------------------------------------------------------
-- 1. Durable pin_locked_until column on public.users (no client grants)
-- ---------------------------------------------------------------------------
alter table public.users
  add column if not exists pin_locked_until timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Serialize auto-quarantine trigger across concurrent report inserts
-- ---------------------------------------------------------------------------
create or replace function public.trg_auto_quarantine_reported_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verified_local_count int;
begin
  -- Lock target user row without blocking FK share locks from concurrent report inserts
  perform 1
  from public.users
  where id = new.reported_user_id
  for no key update;

  select count(distinct r.reporter_id)
  into v_verified_local_count
  from public.user_reports r
  join public.users rep on rep.id = r.reporter_id
  join public.households h on h.id = rep.household_id
  where r.reported_user_id = new.reported_user_id
    and r.created_at >= now() - interval '30 days'
    and h.is_verified_local = true
    and rep.status in ('active', 'paused');

  if v_verified_local_count >= 3 then
    -- Never downgrade 'suspended' accounts
    update public.users
    set status = 'quarantined'
    where id = new.reported_user_id
      and status in ('active', 'paused');

    insert into public.moderation_review_queue (
      user_id,
      reason,
      verified_local_report_count
    )
    values (
      new.reported_user_id,
      'auto_quarantine_3_verified_local_reports',
      v_verified_local_count
    )
    on conflict (user_id) where status = 'pending'
    do update set verified_local_report_count = excluded.verified_local_report_count;
  end if;

  return new;
end;
$$;

revoke execute on function public.trg_auto_quarantine_reported_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. respond_to_connection_request & block_user: NULL guard + household-pair lock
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

  if p_action = 'accept' then
    select u.household_id, u.status
    into v_requester_household_id, v_requester_status
    from public.users u
    where u.id = v_requester_id;

    if v_requester_status is null or v_requester_status not in ('active', 'paused') then
      raise exception 'Requester is not available';
    end if;

    -- Serialize acceptance against concurrent block_user on the same household pair
    perform pg_advisory_xact_lock(
      hashtextextended(
        'hh_pair:' || least(v_caller_household_id, v_requester_household_id)::text
        || ':' || greatest(v_caller_household_id, v_requester_household_id)::text,
        0
      )
    );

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
  else
    v_next_status := 'declined'::public.connection_status_enum;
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

create or replace function public.block_user(
  p_target_user_id uuid
)
returns table (
  connection_id uuid,
  blocked_user_id uuid,
  status public.connection_status_enum
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_household_id uuid;
  v_caller_status public.account_status_enum;
  v_target_household_id uuid;
  v_connection_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Cannot block yourself';
  end if;

  select u.household_id, u.status
  into v_caller_household_id, v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused', 'quarantined') then
    raise exception 'Caller account is not eligible';
  end if;

  select u.household_id
  into v_target_household_id
  from public.users u
  where u.id = p_target_user_id;

  if v_target_household_id is null then
    raise exception 'Target user not found';
  end if;

  if v_target_household_id = v_caller_household_id then
    raise exception 'Cannot block a member of your own household';
  end if;

  -- Serialize block against concurrent respond_to_connection_request('accept') on the same household pair
  perform pg_advisory_xact_lock(
    hashtextextended(
      'hh_pair:' || least(v_caller_household_id, v_target_household_id)::text
      || ':' || greatest(v_caller_household_id, v_target_household_id)::text,
      0
    )
  );

  with updated_connections as (
    update public.connections c
    set status = 'blocked'::public.connection_status_enum,
        responded_at = now()
    where (
        (c.requester_id = v_uid and c.recipient_id = p_target_user_id)
        or (c.requester_id = p_target_user_id and c.recipient_id = v_uid)
      )
    returning c.id
  )
  select uc.id
  into v_connection_id
  from updated_connections uc
  limit 1;

  if v_connection_id is null then
    insert into public.connections (
      requester_id,
      recipient_id,
      status,
      responded_at
    )
    values (
      v_uid,
      p_target_user_id,
      'blocked'::public.connection_status_enum,
      now()
    )
    returning id into v_connection_id;
  end if;

  return query select v_connection_id, p_target_user_id, 'blocked'::public.connection_status_enum;
end;
$$;

revoke execute on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. set_ghost_mode: reject NULL p_enabled
-- ---------------------------------------------------------------------------
create or replace function public.set_ghost_mode(
  p_enabled boolean
)
returns table (
  user_id uuid,
  status public.account_status_enum
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current_status public.account_status_enum;
  v_next_status public.account_status_enum;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_enabled is null then
    raise exception 'Ghost mode setting is required';
  end if;

  select u.status
  into v_current_status
  from public.users u
  where u.id = v_uid
  for update;

  if v_current_status is null then
    raise exception 'User profile not found';
  end if;

  if v_current_status not in ('active', 'paused') then
    raise exception 'Ghost mode is only available for active or paused accounts';
  end if;

  v_next_status := case
    when p_enabled then 'paused'::public.account_status_enum
    else 'active'::public.account_status_enum
  end;

  update public.users u
  set status = v_next_status
  where u.id = v_uid;

  return query select v_uid, v_next_status;
end;
$$;

revoke execute on function public.set_ghost_mode(boolean) from public, anon;
grant execute on function public.set_ghost_mode(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. vouch_for_user: use ON CONFLICT ON CONSTRAINT
-- ---------------------------------------------------------------------------
create or replace function public.vouch_for_user(
  p_vouched_user_id uuid
)
returns table (
  vouch_id uuid,
  vouched_user_id uuid,
  vouch_count int,
  already_vouched boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_status public.account_status_enum;
  v_target_status public.account_status_enum;
  v_responded_at timestamptz;
  v_has_accepted boolean := false;
  v_vouch_id uuid;
  v_already boolean := false;
  v_vouch_count int;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_vouched_user_id is null or p_vouched_user_id = v_uid then
    raise exception 'Cannot vouch for yourself';
  end if;

  select u.status
  into v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status <> 'active' then
    raise exception 'Only active users can vouch for neighbors';
  end if;

  select u.status
  into v_target_status
  from public.users u
  where u.id = p_vouched_user_id;

  if v_target_status is null or v_target_status not in ('active', 'paused') then
    raise exception 'Target user is not eligible for vouching';
  end if;

  select true, c.responded_at
  into v_has_accepted, v_responded_at
  from public.connections c
  where c.status = 'accepted'
    and (
      (c.requester_id = v_uid and c.recipient_id = p_vouched_user_id)
      or (c.requester_id = p_vouched_user_id and c.recipient_id = v_uid)
    )
  limit 1;

  if not coalesce(v_has_accepted, false) then
    raise exception 'Mutual connection required before vouching';
  end if;

  if v_responded_at is null or v_responded_at > now() - interval '48 hours' then
    raise exception 'Vouching unlocks 48 hours after connecting';
  end if;

  insert into public.hometown_vouches (voucher_id, vouched_user_id)
  values (v_uid, p_vouched_user_id)
  on conflict on constraint hometown_vouches_voucher_id_vouched_user_id_key do nothing
  returning id into v_vouch_id;

  if v_vouch_id is null then
    v_already := true;
    select hv.id
    into v_vouch_id
    from public.hometown_vouches hv
    where hv.voucher_id = v_uid
      and hv.vouched_user_id = p_vouched_user_id;
  end if;

  select u.vouch_count
  into v_vouch_count
  from public.users u
  where u.id = p_vouched_user_id;

  return query select v_vouch_id, p_vouched_user_id, v_vouch_count, v_already;
end;
$$;

revoke execute on function public.vouch_for_user(uuid) from public, anon;
grant execute on function public.vouch_for_user(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. get_blurred_match_preview: count all matches before limiting pins to 100
-- ---------------------------------------------------------------------------
create or replace function public.get_blurred_match_preview(
  p_current_lng double precision,
  p_current_lat double precision,
  p_current_radius_meters double precision default 16093.44,
  p_hometown_lng double precision default null,
  p_hometown_lat double precision default null,
  p_hometown_radius_meters double precision default 24140.16
)
returns table (
  exact_match_count int,
  nearby_2mi_count int,
  total_count int,
  used_all_gujarat_fallback boolean,
  effective_radius_meters double precision,
  blurred_pins jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dest extensions.geography := extensions.st_setsrid(extensions.st_makepoint(p_current_lng, p_current_lat), 4326)::extensions.geography;
  v_origin extensions.geography;
  v_current_radius double precision := least(greatest(coalesce(p_current_radius_meters, 16093.44), 0), 40233);
  v_hometown_radius double precision;
  v_has_origin_filter boolean := false;
  v_exact_count int := 0;
  v_used_fallback boolean := false;
  v_effective_radius double precision;
  v_nearby_2mi_count int := 0;
  v_total_count int := 0;
  v_blurred_pins jsonb := '[]'::jsonb;
begin
  if p_hometown_lng is not null and p_hometown_lat is not null and p_hometown_radius_meters is not null then
    v_origin := extensions.st_setsrid(extensions.st_makepoint(p_hometown_lng, p_hometown_lat), 4326)::extensions.geography;
    v_hometown_radius := least(greatest(p_hometown_radius_meters, 0), 80467);
    v_has_origin_filter := true;
  end if;

  if v_has_origin_filter then
    select count(distinct h.id)::int
    into v_exact_count
    from public.households h
    where extensions.st_dwithin(h.public_current_geog, v_dest, v_current_radius)
      and exists (
        select 1
        from public.users u
        where u.household_id = h.id
          and u.status = 'active'
          and extensions.st_dwithin(u.hometown_geog, v_origin, v_hometown_radius)
      );

    if v_exact_count < 3 then
      v_used_fallback := true;
      v_effective_radius := least(greatest(v_current_radius, 24140.16), 40233);
    else
      v_effective_radius := v_current_radius;
    end if;
  else
    select count(distinct h.id)::int
    into v_exact_count
    from public.households h
    where extensions.st_dwithin(h.public_current_geog, v_dest, v_current_radius)
      and exists (
        select 1
        from public.users u
        where u.household_id = h.id
          and u.status = 'active'
      );
    v_effective_radius := v_current_radius;
  end if;

  with all_matched as (
    select
      round(extensions.st_y(h.public_current_geog::extensions.geometry)::numeric, 3)::double precision as public_lat,
      round(extensions.st_x(h.public_current_geog::extensions.geometry)::numeric, 3)::double precision as public_lng,
      extensions.st_distance(h.public_current_geog, v_dest) as distance_meters,
      (
        select count(*)::int
        from public.users u_cnt
        where u_cnt.household_id = h.id
          and u_cnt.status = 'active'
      ) as member_count
    from public.households h
    where extensions.st_dwithin(h.public_current_geog, v_dest, v_effective_radius)
      and exists (
        select 1
        from public.users u
        where u.household_id = h.id
          and u.status = 'active'
          and (
            not v_has_origin_filter
            or v_used_fallback
            or extensions.st_dwithin(u.hometown_geog, v_origin, v_hometown_radius)
          )
      )
  ),
  top_pins as (
    select public_lat, public_lng, member_count, distance_meters
    from all_matched
    order by distance_meters asc
    limit 100
  )
  select
    (select count(*)::int from all_matched),
    (select count(*)::int from all_matched where distance_meters <= 3218.688),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'public_lat', public_lat,
            'public_lng', public_lng,
            'member_count', member_count
          )
          order by distance_meters asc
        )
        from top_pins
      ),
      '[]'::jsonb
    )
  into v_total_count, v_nearby_2mi_count, v_blurred_pins;

  return query select
    v_exact_count,
    v_nearby_2mi_count,
    v_total_count,
    v_used_fallback,
    v_effective_radius,
    v_blurred_pins;
end;
$$;

revoke execute on function public.get_blurred_match_preview(
  double precision, double precision, double precision,
  double precision, double precision, double precision
) from public, anon, authenticated;
grant execute on function public.get_blurred_match_preview(
  double precision, double precision, double precision,
  double precision, double precision, double precision
) to service_role;
