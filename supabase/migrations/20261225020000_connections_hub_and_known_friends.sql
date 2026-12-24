-- 20261225020000_connections_hub_and_known_friends.sql
-- Connections Hub, "Already Know Each Other" (known_friend) flow,
-- withdrawing pending outgoing requests, and Ghost Mode-safe connection reads.

-- ---------------------------------------------------------------------------
-- 1. Relationship type enum & column on public.connections
--    (Keep in sync with packages/shared/src/enums.ts)
-- ---------------------------------------------------------------------------
create type public.connection_relationship_enum as enum ('neighbor_intro', 'known_friend');

alter table public.connections
  add column relationship_type public.connection_relationship_enum not null default 'neighbor_intro';

-- ---------------------------------------------------------------------------
-- 2. Update get_whatsapp_handoff_link for relationship-aware greeting
--    Preserves all existing auth, mutual-acceptance, active/paused, and
--    UTF-8 percent-encoding guardrails.
-- ---------------------------------------------------------------------------
create or replace function public.get_whatsapp_handoff_link(p_connection_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_other_phone text;
  v_other_name text;
  v_hometown text;
  v_relationship_type public.connection_relationship_enum;
  v_text text;
begin
  if v_uid is null then
    raise exception 'Connection not found or not mutually accepted';
  end if;

  select
    case when c.requester_id = v_uid then u_rec.phone_e164 else u_req.phone_e164 end,
    case when c.requester_id = v_uid then u_rec.first_name else u_req.first_name end,
    u_req.hometown_district,
    c.relationship_type
  into v_other_phone, v_other_name, v_hometown, v_relationship_type
  from public.connections c
  join public.users u_req on u_req.id = c.requester_id
  join public.users u_rec on u_rec.id = c.recipient_id
  where c.id = p_connection_id
    and c.status = 'accepted'
    and u_req.status in ('active', 'paused')
    and u_rec.status in ('active', 'paused')
    and (c.requester_id = v_uid or c.recipient_id = v_uid)
    and not exists (
      select 1
      from public.connections blk
      join public.users u1 on u1.household_id = u_req.household_id
      join public.users u2 on u2.household_id = u_rec.household_id
      where blk.status = 'blocked'
        and (
          (blk.requester_id = u1.id and blk.recipient_id = u2.id)
          or (blk.requester_id = u2.id and blk.recipient_id = u1.id)
        )
    );

  if v_other_phone is null then
    raise exception 'Connection not found or not mutually accepted';
  end if;

  if v_relationship_type = 'known_friend' then
    v_text := 'Kem cho ' || v_other_name
              || '! Great finding you on our Second Home neighborhood map in San Antonio.';
  else
    v_text := 'Kem cho ' || v_other_name || '! Connected via our ' || v_hometown
              || ' neighborhood map in San Antonio.';
  end if;

  -- Percent-encode every UTF-8 byte so user-supplied names cannot inject query params.
  return 'https://wa.me/' || ltrim(v_other_phone, '+') || '?text='
         || regexp_replace(encode(convert_to(v_text, 'UTF8'), 'hex'), '(..)', '%\1', 'g');
end;
$$;

revoke execute on function public.get_whatsapp_handoff_link(uuid) from public, anon;
grant execute on function public.get_whatsapp_handoff_link(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. withdraw_connection_request: requester can cancel a pending outgoing request
--    Acquires household-pair advisory lock BEFORE locking/deleting the row to
--    match respond_to_connection_request and block_user lock ordering.
-- ---------------------------------------------------------------------------
create or replace function public.withdraw_connection_request(
  p_connection_id uuid
)
returns table (
  connection_id uuid,
  recipient_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_household_id uuid;
  v_caller_status public.account_status_enum;
  v_recipient_id uuid;
  v_recipient_household_id uuid;
  v_deleted_id uuid;
  v_deleted_recipient_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select u.household_id, u.status
  into v_caller_household_id, v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused') then
    raise exception 'Account must be active to withdraw connection requests';
  end if;

  select c.recipient_id
  into v_recipient_id
  from public.connections c
  where c.id = p_connection_id
    and c.requester_id = v_uid
    and c.status = 'pending';

  if v_recipient_id is null then
    raise exception 'Pending connection request not found';
  end if;

  select u.household_id
  into v_recipient_household_id
  from public.users u
  where u.id = v_recipient_id;

  if v_recipient_household_id is null then
    raise exception 'Pending connection request not found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      'hh_pair:' || least(v_caller_household_id, v_recipient_household_id)::text
      || ':' || greatest(v_caller_household_id, v_recipient_household_id)::text,
      0
    )
  );

  delete from public.connections c
  where c.id = p_connection_id
    and c.requester_id = v_uid
    and c.status = 'pending'
  returning c.id, c.recipient_id
  into v_deleted_id, v_deleted_recipient_id;

  if v_deleted_id is null then
    raise exception 'Pending connection request not found';
  end if;

  return query select v_deleted_id, v_deleted_recipient_id;
end;
$$;

revoke execute on function public.withdraw_connection_request(uuid) from public, anon;
grant execute on function public.withdraw_connection_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. list_my_connections: returns safe connection & counterpart metadata
--    Includes Ghost Mode (paused) counterparts while suppressing their public
--    San Antonio coordinates. Never returns phone_e164, exact_current_geog,
--    or invite_code.
-- ---------------------------------------------------------------------------
create or replace function public.list_my_connections()
returns table (
  connection_id uuid,
  direction text,
  status public.connection_status_enum,
  relationship_type public.connection_relationship_enum,
  icebreaker_text text,
  created_at timestamptz,
  responded_at timestamptz,
  counterpart_user_id uuid,
  counterpart_first_name text,
  counterpart_avatar_url text,
  counterpart_age_bracket public.age_bracket_enum,
  counterpart_hometown_name text,
  counterpart_hometown_district text,
  counterpart_hometown_lat double precision,
  counterpart_hometown_lng double precision,
  counterpart_vouch_count int,
  counterpart_is_hometown_visit_verified boolean,
  counterpart_is_paused boolean,
  counterpart_household_id uuid,
  counterpart_household_label text,
  counterpart_life_stage public.life_stage_enum,
  counterpart_neighborhood_name text,
  counterpart_is_verified_local boolean,
  counterpart_public_lat double precision,
  counterpart_public_lng double precision
)
language sql
stable
security definer
set search_path = ''
as $$
  with caller as (
    select me.id as uid, me.household_id
    from public.users me
    where me.id = (select auth.uid())
      and me.status in ('quarantined', 'active', 'paused')
  )
  select
    c.id as connection_id,
    case when c.requester_id = me_ctx.uid then 'outgoing' else 'incoming' end as direction,
    c.status,
    c.relationship_type,
    c.icebreaker_text,
    c.created_at,
    c.responded_at,
    other.id as counterpart_user_id,
    other.first_name as counterpart_first_name,
    other.avatar_url as counterpart_avatar_url,
    other.age_bracket as counterpart_age_bracket,
    other.hometown_name as counterpart_hometown_name,
    other.hometown_district as counterpart_hometown_district,
    extensions.st_y(other.hometown_geog::extensions.geometry) as counterpart_hometown_lat,
    extensions.st_x(other.hometown_geog::extensions.geometry) as counterpart_hometown_lng,
    other.vouch_count as counterpart_vouch_count,
    other.is_hometown_visit_verified as counterpart_is_hometown_visit_verified,
    (other.status = 'paused') as counterpart_is_paused,
    h.id as counterpart_household_id,
    h.display_label as counterpart_household_label,
    h.life_stage as counterpart_life_stage,
    h.neighborhood_name as counterpart_neighborhood_name,
    h.is_verified_local as counterpart_is_verified_local,
    case
      when other.status = 'active'
        then extensions.st_y(h.public_current_geog::extensions.geometry)
      else null
    end as counterpart_public_lat,
    case
      when other.status = 'active'
        then extensions.st_x(h.public_current_geog::extensions.geometry)
      else null
    end as counterpart_public_lng
  from public.connections c
  cross join caller me_ctx
  join public.users other
    on other.id = case when c.requester_id = me_ctx.uid then c.recipient_id else c.requester_id end
  join public.households h on h.id = other.household_id
  where
    (c.requester_id = me_ctx.uid or c.recipient_id = me_ctx.uid)
    and c.status in ('pending', 'accepted', 'declined')
    and other.status in ('active', 'paused')
    and not exists (
      select 1
      from public.connections blk
      join public.users u1 on u1.household_id = me_ctx.household_id
      join public.users u2 on u2.household_id = other.household_id
      where blk.status = 'blocked'
        and (
          (blk.requester_id = u1.id and blk.recipient_id = u2.id)
          or (blk.requester_id = u2.id and blk.recipient_id = u1.id)
        )
    )
  order by
    case c.status when 'accepted' then 1 when 'pending' then 2 else 3 end,
    coalesce(c.responded_at, c.created_at) desc,
    c.id asc
  limit 500;
$$;

revoke execute on function public.list_my_connections() from public, anon;
grant execute on function public.list_my_connections() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. list_my_connected_households: powers "My Circle" map view and drawer
--    fallback for pending/accepted households outside current filters or in
--    Ghost Mode. Suppresses coordinates when no visible member is active.
--    Never exposes phone_e164, exact_current_geog, or invite_code.
-- ---------------------------------------------------------------------------
create or replace function public.list_my_connected_households(
  p_current_lng double precision default null,
  p_current_lat double precision default null
)
returns table (
  household_id uuid,
  display_label text,
  life_stage public.life_stage_enum,
  neighborhood_name text,
  is_verified_local boolean,
  has_active_pin boolean,
  public_lng double precision,
  public_lat double precision,
  distance_meters double precision,
  members jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with dest_point as (
    select case
      when p_current_lng is not null
        and p_current_lat is not null
        and p_current_lng between -180 and 180
        and p_current_lat between -90 and 90
        then extensions.st_setsrid(extensions.st_makepoint(p_current_lng, p_current_lat), 4326)::extensions.geography
      else null
    end as geog
  ),
  caller as (
    select me.id as uid, me.household_id
    from public.users me
    where me.id = (select auth.uid())
      and me.status in ('quarantined', 'active', 'paused')
  )
  select
    h.id as household_id,
    h.display_label,
    h.life_stage,
    h.neighborhood_name,
    h.is_verified_local,
    coalesce(bool_or(u.status = 'active'), false) as has_active_pin,
    case
      when coalesce(bool_or(u.status = 'active'), false)
        then extensions.st_x(h.public_current_geog::extensions.geometry)
      else null
    end as public_lng,
    case
      when coalesce(bool_or(u.status = 'active'), false)
        then extensions.st_y(h.public_current_geog::extensions.geometry)
      else null
    end as public_lat,
    case
      when coalesce(bool_or(u.status = 'active'), false) and d.geog is not null
        then extensions.st_distance(h.public_current_geog, d.geog)
      else null
    end as distance_meters,
    jsonb_agg(
      jsonb_build_object(
        'user_id', u.id,
        'first_name', u.first_name,
        'avatar_url', u.avatar_url,
        'age_bracket', u.age_bracket,
        'hometown_name', u.hometown_name,
        'hometown_district', u.hometown_district,
        'hometown_lat', extensions.st_y(u.hometown_geog::extensions.geometry),
        'hometown_lng', extensions.st_x(u.hometown_geog::extensions.geometry),
        'vouch_count', u.vouch_count,
        'is_hometown_visit_verified', u.is_hometown_visit_verified,
        'interests', u.interests
      )
      order by u.is_household_admin desc, u.created_at asc, u.id asc
    ) as members
  from public.households h
  join public.users u on u.household_id = h.id
  cross join dest_point d
  cross join caller me_ctx
  where
    h.id <> me_ctx.household_id
    and exists (
      select 1
      from public.connections c
      join public.users cu on cu.household_id = h.id
      where c.status in ('pending', 'accepted')
        and cu.status in ('active', 'paused')
        and (
          (c.requester_id = me_ctx.uid and c.recipient_id = cu.id)
          or (c.recipient_id = me_ctx.uid and c.requester_id = cu.id)
        )
    )
    and not exists (
      select 1
      from public.connections blk
      join public.users u1 on u1.household_id = me_ctx.household_id
      join public.users u2 on u2.household_id = h.id
      where blk.status = 'blocked'
        and (
          (blk.requester_id = u1.id and blk.recipient_id = u2.id)
          or (blk.requester_id = u2.id and blk.recipient_id = u1.id)
        )
    )
    and (
      u.status = 'active'
      or (
        u.status = 'paused'
        and exists (
          select 1
          from public.connections mc
          where mc.status in ('pending', 'accepted')
            and (
              (mc.requester_id = me_ctx.uid and mc.recipient_id = u.id)
              or (mc.recipient_id = me_ctx.uid and mc.requester_id = u.id)
            )
        )
      )
    )
  group by h.id, d.geog
  order by has_active_pin desc, distance_meters asc nulls last, h.id asc
  limit 100;
$$;

revoke execute on function public.list_my_connected_households(double precision, double precision)
  from public, anon;
grant execute on function public.list_my_connected_households(double precision, double precision)
  to authenticated;
