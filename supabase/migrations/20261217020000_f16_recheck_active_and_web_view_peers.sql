-- 20261217020000_f16_recheck_active_and_web_view_peers.sql
-- 1. Recheck u.status = 'active' inside create_community_pin_record write transaction
--    to close the TOCTOU window between handler profile read and DB insert.
-- 2. Require at least one endorsement from a distinct household (in addition to
--    the creator) before surfacing a community spot on web_community_pins_view.

create or replace function public.create_community_pin_record(
  p_created_by uuid,
  p_name text,
  p_category public.community_pin_category_enum,
  p_neighborhood_name text,
  p_address_line text,
  p_notes text,
  p_lat double precision,
  p_lng double precision
)
returns table (
  id uuid,
  name text,
  category public.community_pin_category_enum,
  neighborhood_name text,
  address_line text,
  notes text,
  lat double precision,
  lng double precision,
  endorsement_count int,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point extensions.geography;
  v_clean_name text;
  v_clean_neighborhood text;
  v_clean_address text;
  v_clean_notes text;
  v_pin_id uuid;
  v_user_status public.account_status_enum;
  v_exact_home extensions.geography;
begin
  v_clean_name := btrim(p_name);
  v_clean_neighborhood := btrim(p_neighborhood_name);
  v_clean_address := nullif(btrim(coalesce(p_address_line, '')), '');
  v_clean_notes := btrim(p_notes);
  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  select u.status, h.exact_current_geog
  into v_user_status, v_exact_home
  from public.users u
  join public.households h on h.id = u.household_id
  where u.id = p_created_by
  for share of u;

  if not found or v_user_status <> 'active' then
    raise exception 'account_not_active' using errcode = 'P0001';
  end if;

  if extensions.st_dwithin(v_exact_home, v_point, 75) then
    raise exception 'residential_address_not_allowed' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(lower(v_clean_name), 0));

  if exists (
    select 1
    from public.community_pins existing
    where existing.status = 'active'
      and lower(btrim(existing.name)) = lower(v_clean_name)
      and extensions.st_dwithin(existing.location_geog, v_point, 200)
  ) then
    raise exception 'duplicate_community_pin' using errcode = 'P0001';
  end if;

  insert into public.community_pins (
    created_by,
    name,
    category,
    neighborhood_name,
    address_line,
    notes,
    location_geog,
    status
  )
  values (
    p_created_by,
    v_clean_name,
    p_category,
    v_clean_neighborhood,
    v_clean_address,
    v_clean_notes,
    v_point,
    'active'
  )
  returning public.community_pins.id
  into v_pin_id;

  insert into public.community_pin_endorsements (pin_id, user_id)
  values (v_pin_id, p_created_by)
  on conflict (pin_id, user_id) do nothing;

  return query
  select
    p.id,
    p.name,
    p.category,
    p.neighborhood_name,
    p.address_line,
    p.notes,
    extensions.st_y(p.location_geog::extensions.geometry) as lat,
    extensions.st_x(p.location_geog::extensions.geometry) as lng,
    p.endorsement_count,
    p.created_at
  from public.community_pins p
  where p.id = v_pin_id;
end;
$$;

revoke execute on function public.create_community_pin_record(
  uuid,
  text,
  public.community_pin_category_enum,
  text,
  text,
  text,
  double precision,
  double precision
) from public, anon, authenticated;

grant execute on function public.create_community_pin_record(
  uuid,
  text,
  public.community_pin_category_enum,
  text,
  text,
  text,
  double precision,
  double precision
) to service_role;

create or replace view public.web_community_pins_view as
select
  p.id,
  p.name,
  p.category,
  p.neighborhood_name,
  p.address_line,
  p.notes,
  extensions.st_y(p.location_geog::extensions.geometry) as lat,
  extensions.st_x(p.location_geog::extensions.geometry) as lng,
  p.endorsement_count,
  p.created_at
from public.community_pins p
join public.users creator on creator.id = p.created_by
where p.status = 'active'
  and p.endorsement_count >= 2
  and exists (
    select 1
    from public.community_pin_endorsements e
    join public.users endorser on endorser.id = e.user_id
    where e.pin_id = p.id
      and endorser.household_id <> creator.household_id
  );

revoke all on public.web_community_pins_view from public, anon, authenticated;
grant select on public.web_community_pins_view to service_role;
