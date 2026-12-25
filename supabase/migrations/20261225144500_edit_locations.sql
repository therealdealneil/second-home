-- 20261225144500_edit_locations.sql
-- Support editing Gujarat hometown origin (per-user, gazetteer-validated, resets
-- Hometown Visit badge) and updating San Antonio household location (admin-only,
-- attested GPS Edge Function via service-role RPC, preserves public_current_geog on
-- unchanged coordinates, persists durable GPS fix, and resets Verified Local if moved > 2 mi).

alter table public.users
  add column if not exists hometown_updated_at timestamptz;

alter table public.households
  add column if not exists location_updated_at timestamptz;

-- ---------------------------------------------------------------------------
-- 1. Per-user Gujarat hometown edit (authenticated)
-- ---------------------------------------------------------------------------
create or replace function public.update_my_hometown(
  p_location_id text
)
returns table (
  hometown_name text,
  hometown_district text,
  hometown_lat double precision,
  hometown_lng double precision,
  is_hometown_visit_verified boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_user public.users%rowtype;
  v_loc public.gujarat_locations%rowtype;
  v_now timestamptz := now();
  v_changed boolean;
  v_next_verified boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_location_id is null or btrim(p_location_id) = '' then
    raise exception 'Hometown location is required';
  end if;

  select u.*
  into v_user
  from public.users u
  where u.id = v_uid
  for update;

  if not found then
    raise exception 'User profile not found';
  end if;

  if v_user.status not in ('active', 'paused', 'quarantined') then
    raise exception 'Account is not eligible to update hometown';
  end if;

  select g.*
  into v_loc
  from public.gujarat_locations g
  where g.id = btrim(p_location_id);

  if not found then
    raise exception 'Unknown Gujarat hometown location';
  end if;

  v_changed := (v_user.hometown_name <> v_loc.display_name)
    or (v_user.hometown_district <> v_loc.district);

  if not v_changed then
    return query select
      v_user.hometown_name,
      v_user.hometown_district,
      v_loc.lat,
      v_loc.lng,
      v_user.is_hometown_visit_verified;
    return;
  end if;

  -- Allow free edits within 24h of account creation (onboarding mistakes);
  -- thereafter enforce a 7-day cooldown to deter match-alert farming.
  if (v_now - v_user.created_at) >= interval '24 hours'
     and v_user.hometown_updated_at is not null
     and (v_now - v_user.hometown_updated_at) < interval '7 days' then
    raise exception 'HOMETOWN_COOLDOWN_ACTIVE: You can change your Gujarat origin once every 7 days.';
  end if;

  v_next_verified := false;

  update public.users u
  set hometown_name = v_loc.display_name,
      hometown_district = v_loc.district,
      hometown_geog = extensions.st_setsrid(extensions.st_makepoint(v_loc.lng, v_loc.lat), 4326)::extensions.geography,
      hometown_updated_at = v_now,
      is_hometown_visit_verified = v_next_verified
  where u.id = v_uid;

  return query select
    v_loc.display_name,
    v_loc.district,
    v_loc.lat,
    v_loc.lng,
    v_next_verified;
end;
$$;

revoke execute on function public.update_my_hometown(text) from public, anon;
grant execute on function public.update_my_hometown(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Admin-only San Antonio household location update (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.update_household_location_atomic(
  p_user_id uuid,
  p_exact_lng double precision,
  p_exact_lat double precision,
  p_public_lng double precision,
  p_public_lat double precision,
  p_h3_index_res7 text,
  p_neighborhood_name text,
  p_account_status public.account_status_enum,
  p_now timestamptz
)
returns table (
  household_id uuid,
  neighborhood_name text,
  h3_index_res7 text,
  public_lat double precision,
  public_lng double precision,
  is_verified_local boolean,
  location_updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.users%rowtype;
  v_household public.households%rowtype;
  v_new_exact extensions.geography(Point, 4326);
  v_new_public extensions.geography(Point, 4326);
  v_moved_meters double precision;
  v_next_verified boolean;
  v_next_public extensions.geography(Point, 4326);
  v_next_public_lat double precision;
  v_next_public_lng double precision;
  v_next_h3 text;
  v_next_neighborhood text;
  v_now timestamptz := coalesce(p_now, now());
begin
  if p_user_id is null then
    raise exception 'User ID is required';
  end if;

  select u.*
  into v_user
  from public.users u
  where u.id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if v_user.status = 'suspended' then
    raise exception 'ACCOUNT_SUSPENDED';
  end if;

  if not v_user.is_household_admin then
    raise exception 'ADMIN_REQUIRED: Only the household admin can update the San Antonio location.';
  end if;

  select h.*
  into v_household
  from public.households h
  where h.id = v_user.household_id
  for update;

  if not found then
    raise exception 'HOUSEHOLD_NOT_FOUND';
  end if;

  -- Allow free corrections within 24h of household creation; thereafter
  -- enforce a 30-day cooldown to protect pin stability and prevent triangulation.
  if (v_now - v_household.created_at) >= interval '24 hours'
     and v_household.location_updated_at is not null
     and (v_now - v_household.location_updated_at) < interval '30 days' then
    raise exception 'LOCATION_COOLDOWN_ACTIVE: Your San Antonio household location can be updated once every 30 days.';
  end if;

  v_new_exact := extensions.st_setsrid(extensions.st_makepoint(p_exact_lng, p_exact_lat), 4326)::extensions.geography;
  v_new_public := extensions.st_setsrid(extensions.st_makepoint(p_public_lng, p_public_lat), 4326)::extensions.geography;

  v_moved_meters := extensions.st_distance(v_household.exact_current_geog, v_new_exact);

  -- Preserve the existing static fuzzed public point when coordinates have not
  -- meaningfully changed (< 1 m), preventing repeated offset sampling during the 24h window.
  if v_moved_meters < 1.0 then
    v_next_public := v_household.public_current_geog;
    v_next_public_lat := extensions.st_y(v_household.public_current_geog::extensions.geometry);
    v_next_public_lng := extensions.st_x(v_household.public_current_geog::extensions.geometry);
    v_next_h3 := v_household.h3_index_res7;
    v_next_neighborhood := v_household.neighborhood_name;
  else
    v_next_public := v_new_public;
    v_next_public_lat := p_public_lat;
    v_next_public_lng := p_public_lng;
    v_next_h3 := p_h3_index_res7;
    v_next_neighborhood := p_neighborhood_name;
  end if;

  -- Reset Verified Local badge if the household moved more than 2 miles (3,218.688 m).
  v_next_verified := case
    when v_moved_meters > 3218.688 then false
    else v_household.is_verified_local
  end;

  update public.households h
  set exact_current_geog = v_new_exact,
      public_current_geog = v_next_public,
      h3_index_res7 = v_next_h3,
      neighborhood_name = v_next_neighborhood,
      is_verified_local = v_next_verified,
      location_updated_at = v_now,
      updated_at = v_now
  where h.id = v_household.id;

  -- Persist durable GPS fix + verification time atomically without overwriting a
  -- newer durable GPS fix, and apply gate quarantine without auto-reactivating.
  update public.users u
  set last_verified_at = greatest(coalesce(u.last_verified_at, v_now), v_now),
      last_gps_lat = case
        when u.last_gps_at is null or u.last_gps_at <= v_now then p_exact_lat
        else u.last_gps_lat
      end,
      last_gps_lng = case
        when u.last_gps_at is null or u.last_gps_at <= v_now then p_exact_lng
        else u.last_gps_lng
      end,
      last_gps_at = case
        when u.last_gps_at is null or u.last_gps_at <= v_now then v_now
        else u.last_gps_at
      end,
      status = case
        when p_account_status = 'quarantined'::public.account_status_enum
             and u.status = 'active'::public.account_status_enum
          then 'quarantined'::public.account_status_enum
        else u.status
      end
  where u.id = p_user_id;

  return query select
    v_household.id,
    v_next_neighborhood,
    v_next_h3,
    v_next_public_lat,
    v_next_public_lng,
    v_next_verified,
    v_now;
end;
$$;

revoke execute on function public.update_household_location_atomic(
  uuid, double precision, double precision, double precision, double precision, text, text, public.account_status_enum, timestamptz
) from public, anon, authenticated;
grant execute on function public.update_household_location_atomic(
  uuid, double precision, double precision, double precision, double precision, text, text, public.account_status_enum, timestamptz
) to service_role;
