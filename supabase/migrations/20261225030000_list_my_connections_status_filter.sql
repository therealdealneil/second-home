-- Prevent accepted connections from starving pending incoming/outgoing requests
-- in public.list_my_connections() by supporting status-specific pagination and
-- partitioning un-filtered queries per status.

drop function if exists public.list_my_connections();

create or replace function public.list_my_connections(
  p_status public.connection_status_enum default null,
  p_limit integer default 200,
  p_offset integer default 0
)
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
  with params as (
    select
      least(greatest(coalesce(p_limit, 200), 1), 500) as row_limit,
      greatest(coalesce(p_offset, 0), 0) as row_offset
  ),
  caller as (
    select me.id as uid, me.household_id
    from public.users me
    where me.id = (select auth.uid())
      and me.status in ('quarantined', 'active', 'paused')
  ),
  ranked as (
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
      end as counterpart_public_lng,
      row_number() over (
        partition by c.status
        order by coalesce(c.responded_at, c.created_at) desc, c.id asc
      ) as status_rn
    from public.connections c
    cross join caller me_ctx
    join public.users other
      on other.id = case when c.requester_id = me_ctx.uid then c.recipient_id else c.requester_id end
    join public.households h on h.id = other.household_id
    where
      (c.requester_id = me_ctx.uid or c.recipient_id = me_ctx.uid)
      and c.status in ('pending', 'accepted', 'declined')
      and (p_status is null or (p_status <> 'blocked' and c.status = p_status))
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
  )
  select
    r.connection_id,
    r.direction,
    r.status,
    r.relationship_type,
    r.icebreaker_text,
    r.created_at,
    r.responded_at,
    r.counterpart_user_id,
    r.counterpart_first_name,
    r.counterpart_avatar_url,
    r.counterpart_age_bracket,
    r.counterpart_hometown_name,
    r.counterpart_hometown_district,
    r.counterpart_hometown_lat,
    r.counterpart_hometown_lng,
    r.counterpart_vouch_count,
    r.counterpart_is_hometown_visit_verified,
    r.counterpart_is_paused,
    r.counterpart_household_id,
    r.counterpart_household_label,
    r.counterpart_life_stage,
    r.counterpart_neighborhood_name,
    r.counterpart_is_verified_local,
    r.counterpart_public_lat,
    r.counterpart_public_lng
  from ranked r
  cross join params p
  where r.status_rn > p.row_offset
    and r.status_rn <= p.row_offset + p.row_limit
  order by
    case r.status when 'pending' then 1 when 'accepted' then 2 else 3 end,
    r.status_rn asc;
$$;

revoke execute on function public.list_my_connections(public.connection_status_enum, integer, integer)
  from public, anon;
grant execute on function public.list_my_connections(public.connection_status_enum, integer, integer)
  to authenticated;
