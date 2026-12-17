-- 20261216000000_f16_community_pins.sql
-- F-16: "Taste of Home" Community Pins
-- Allows verified active users in Greater San Antonio to pin and endorse trusted
-- local spots (groceries, temples, Garba venues, food/sweets, doctors, cultural orgs)
-- and exposes a read-only, PII-free view for the Next.js web preview.

-- ---------------------------------------------------------------------------
-- 1. Enums (kept in sync with packages/shared/src/enums.ts)
-- ---------------------------------------------------------------------------
create type public.community_pin_category_enum as enum (
  'grocery',
  'temple',
  'garba_venue',
  'restaurant_sweets',
  'doctor_clinic',
  'cultural_org'
);

create type public.community_pin_status_enum as enum (
  'active',
  'quarantined',
  'removed'
);

-- ---------------------------------------------------------------------------
-- 2. Tables & Indexes (RLS enabled in the same migration)
-- ---------------------------------------------------------------------------
create table public.community_pins (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.users (id) on delete cascade,
  name text not null,
  category public.community_pin_category_enum not null,
  neighborhood_name text not null,
  address_line text,
  notes text not null,
  location_geog geography(point, 4326) not null,
  status public.community_pin_status_enum not null default 'active',
  endorsement_count int not null default 0 check (endorsement_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_pins_name_len
    check (char_length(btrim(name)) between 2 and 80),
  constraint community_pins_neighborhood_len
    check (char_length(btrim(neighborhood_name)) between 2 and 80),
  constraint community_pins_address_len
    check (address_line is null or char_length(btrim(address_line)) <= 120),
  constraint community_pins_notes_len
    check (char_length(btrim(notes)) between 10 and 240),
  constraint community_pins_notes_no_links
    check (notes !~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'),
  constraint community_pins_notes_no_phone
    check (
      regexp_replace(
        regexp_replace(
          notes,
          '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])',
          ' ',
          'g'
        ),
        E'[+(). \\t\\u00A0-]',
        '',
        'g'
      ) !~ '[0-9]{10,}'
    )
);

create index idx_community_pins_location_geog
  on public.community_pins using gist (location_geog);

create index idx_community_pins_active_cat_endorsements
  on public.community_pins (category, endorsement_count desc, created_at desc)
  where status = 'active';

create index idx_community_pins_created_by
  on public.community_pins (created_by);

alter table public.community_pins enable row level security;

create table public.community_pin_endorsements (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.community_pins (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (pin_id, user_id)
);

create index idx_community_pin_endorsements_pin
  on public.community_pin_endorsements (pin_id);

create index idx_community_pin_endorsements_user
  on public.community_pin_endorsements (user_id);

alter table public.community_pin_endorsements enable row level security;

create table public.community_pin_reports (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.community_pins (id) on delete cascade,
  reporter_id uuid not null references public.users (id) on delete cascade,
  reason_code text not null
    check (reason_code in ('closed_or_moved', 'spam', 'wrong_location', 'inappropriate')),
  details text check (details is null or char_length(btrim(details)) <= 300),
  created_at timestamptz not null default now(),
  unique (pin_id, reporter_id)
);

create index idx_community_pin_reports_pin_created
  on public.community_pin_reports (pin_id, created_at desc);

alter table public.community_pin_reports enable row level security;

-- Lock down direct table access; clients use SECURITY DEFINER RPCs or Edge Functions.
revoke all on table public.community_pins from public, anon, authenticated;
revoke all on table public.community_pin_endorsements from public, anon, authenticated;
revoke all on table public.community_pin_reports from public, anon, authenticated;

grant select, insert, update, delete on table public.community_pins to service_role;
grant select, insert, update, delete on table public.community_pin_endorsements to service_role;
grant select, insert, update, delete on table public.community_pin_reports to service_role;

-- ---------------------------------------------------------------------------
-- 3. Triggers (endorsement counter sync + >= 3 Verified Local auto-quarantine)
-- ---------------------------------------------------------------------------
create or replace function public.trg_sync_community_pin_endorsement_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin_id uuid;
begin
  v_pin_id := coalesce(new.pin_id, old.pin_id);
  update public.community_pins p
  set
    endorsement_count = (
      select count(*)::int
      from public.community_pin_endorsements e
      where e.pin_id = v_pin_id
    ),
    updated_at = now()
  where p.id = v_pin_id;

  return coalesce(new, old);
end;
$$;

revoke execute on function public.trg_sync_community_pin_endorsement_count()
  from public, anon, authenticated;

create trigger trg_community_pin_endorsements_sync_count
  after insert or delete on public.community_pin_endorsements
  for each row
  execute function public.trg_sync_community_pin_endorsement_count();

create or replace function public.trg_auto_quarantine_community_pin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin_status public.community_pin_status_enum;
  v_verified_report_count int;
begin
  select p.status
  into v_pin_status
  from public.community_pins p
  where p.id = new.pin_id
  for no key update;

  if not found or v_pin_status <> 'active' then
    return new;
  end if;

  select count(distinct r.reporter_id)::int
  into v_verified_report_count
  from public.community_pin_reports r
  join public.users u on u.id = r.reporter_id
  join public.households h on h.id = u.household_id
  where r.pin_id = new.pin_id
    and r.created_at >= now() - interval '30 days'
    and u.status in ('active', 'paused')
    and h.is_verified_local = true;

  if v_verified_report_count >= 3 then
    update public.community_pins
    set
      status = 'quarantined',
      updated_at = now()
    where id = new.pin_id
      and status = 'active';
  end if;

  return new;
end;
$$;

revoke execute on function public.trg_auto_quarantine_community_pin()
  from public, anon, authenticated;

create trigger trg_community_pin_reports_auto_quarantine
  after insert on public.community_pin_reports
  for each row
  execute function public.trg_auto_quarantine_community_pin();

-- ---------------------------------------------------------------------------
-- 4. Read-Only Web View (zero user IDs or PII)
-- ---------------------------------------------------------------------------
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
where p.status = 'active';

revoke all on public.web_community_pins_view from public, anon, authenticated;
grant select on public.web_community_pins_view to service_role;

-- ---------------------------------------------------------------------------
-- 5. SECURITY DEFINER RPCs
-- ---------------------------------------------------------------------------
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
  v_created_at timestamptz;
begin
  v_clean_name := btrim(p_name);
  v_clean_neighborhood := btrim(p_neighborhood_name);
  v_clean_address := nullif(btrim(coalesce(p_address_line, '')), '');
  v_clean_notes := btrim(p_notes);
  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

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
  returning public.community_pins.id, public.community_pins.created_at
  into v_pin_id, v_created_at;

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

create or replace function public.list_community_pins(
  p_category public.community_pin_category_enum default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters double precision default null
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
  created_by_first_name text,
  created_by_verified_local boolean,
  viewer_has_endorsed boolean,
  distance_meters double precision,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with viewer as (
    select (select auth.uid()) as uid
  ),
  ref_point as (
    select case
      when p_lat is not null and p_lng is not null
        then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
      else null
    end as geog
  )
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
    u.first_name as created_by_first_name,
    h.is_verified_local as created_by_verified_local,
    exists (
      select 1
      from public.community_pin_endorsements e
      where e.pin_id = p.id
        and e.user_id = v.uid
    ) as viewer_has_endorsed,
    case
      when r.geog is not null then extensions.st_distance(p.location_geog, r.geog)
      else null
    end as distance_meters,
    p.created_at
  from public.community_pins p
  join public.users u on u.id = p.created_by
  join public.households h on h.id = u.household_id
  cross join viewer v
  cross join ref_point r
  where v.uid is not null
    and exists (
      select 1
      from public.users me
      where me.id = v.uid
        and me.status in ('quarantined', 'active', 'paused')
    )
    and p.status = 'active'
    and (p_category is null or p.category = p_category)
    and (
      r.geog is null
      or p_radius_meters is null
      or extensions.st_dwithin(
        p.location_geog,
        r.geog,
        least(greatest(p_radius_meters, 0), 40233)
      )
    )
  order by
    case when r.geog is not null then extensions.st_distance(p.location_geog, r.geog) else 0 end asc,
    p.endorsement_count desc,
    p.created_at desc
  limit 100;
$$;

revoke execute on function public.list_community_pins(
  public.community_pin_category_enum,
  double precision,
  double precision,
  double precision
) from public, anon;

grant execute on function public.list_community_pins(
  public.community_pin_category_enum,
  double precision,
  double precision,
  double precision
) to authenticated;

create or replace function public.toggle_community_pin_endorsement(p_pin_id uuid)
returns table (
  endorsed boolean,
  endorsement_count int
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_user_status public.account_status_enum;
  v_pin_status public.community_pin_status_enum;
  v_deleted_id uuid;
  v_endorsed boolean;
  v_count int;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select u.status
  into v_user_status
  from public.users u
  where u.id = v_uid;

  if not found or v_user_status <> 'active' then
    raise exception 'Active account required to endorse spots' using errcode = '42501';
  end if;

  select p.status
  into v_pin_status
  from public.community_pins p
  where p.id = p_pin_id
  for no key update;

  if not found or v_pin_status <> 'active' then
    raise exception 'Community spot not found' using errcode = 'P0002';
  end if;

  delete from public.community_pin_endorsements e
  where e.pin_id = p_pin_id
    and e.user_id = v_uid
  returning e.id into v_deleted_id;

  if v_deleted_id is not null then
    v_endorsed := false;
  else
    insert into public.community_pin_endorsements (pin_id, user_id)
    values (p_pin_id, v_uid)
    on conflict (pin_id, user_id) do nothing;
    v_endorsed := true;
  end if;

  select p.endorsement_count
  into v_count
  from public.community_pins p
  where p.id = p_pin_id;

  return query select v_endorsed, v_count;
end;
$$;

revoke execute on function public.toggle_community_pin_endorsement(uuid) from public, anon;
grant execute on function public.toggle_community_pin_endorsement(uuid) to authenticated;

create or replace function public.report_community_pin(
  p_pin_id uuid,
  p_reason_code text,
  p_details text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_user_status public.account_status_enum;
  v_pin_status public.community_pin_status_enum;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select u.status
  into v_user_status
  from public.users u
  where u.id = v_uid;

  if not found or v_user_status not in ('active', 'paused') then
    raise exception 'Active account required to report spots' using errcode = '42501';
  end if;

  select p.status
  into v_pin_status
  from public.community_pins p
  where p.id = p_pin_id;

  if not found or v_pin_status <> 'active' then
    raise exception 'Community spot not found' using errcode = 'P0002';
  end if;

  insert into public.community_pin_reports (pin_id, reporter_id, reason_code, details)
  values (p_pin_id, v_uid, p_reason_code, nullif(btrim(coalesce(p_details, '')), ''))
  on conflict (pin_id, reporter_id) do nothing;

  return jsonb_build_object('reported', true);
end;
$$;

revoke execute on function public.report_community_pin(uuid, text, text) from public, anon;
grant execute on function public.report_community_pin(uuid, text, text) to authenticated;
