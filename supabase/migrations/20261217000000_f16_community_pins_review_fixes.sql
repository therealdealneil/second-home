-- 20261217000000_f16_community_pins_review_fixes.sql
-- CodeRabbit review remediations for F-16 community pins:
-- 1. Normalize \r\n in community_pins_notes_no_phone CHECK constraint.
-- 2. Use atomic +1 / -1 in trg_sync_community_pin_endorsement_count to prevent stale recount races.
-- 3. Reject pins within 75m of the creator's own household exact_current_geog (prevent private home leaks).
-- 4. Allow expired (> 30 days) reports to be refreshed on conflict and re-evaluated by the quarantine trigger.

-- ---------------------------------------------------------------------------
-- 1. Phone CHECK constraint with \r\n normalization
-- ---------------------------------------------------------------------------
alter table public.community_pins
  drop constraint if exists community_pins_notes_no_phone;

alter table public.community_pins
  add constraint community_pins_notes_no_phone check (
    regexp_replace(
      regexp_replace(
        notes,
        '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])',
        ' ',
        'g'
      ),
      E'[+(). \\t\\r\\n\\u00A0-]',
      '',
      'g'
    ) !~ '[0-9]{10,}'
  );

-- ---------------------------------------------------------------------------
-- 2. Atomic endorsement counter trigger
-- ---------------------------------------------------------------------------
create or replace function public.trg_sync_community_pin_endorsement_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.community_pins p
    set
      endorsement_count = p.endorsement_count + 1,
      updated_at = now()
    where p.id = new.pin_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.community_pins p
    set
      endorsement_count = greatest(0, p.endorsement_count - 1),
      updated_at = now()
    where p.id = old.pin_id;
    return old;
  end if;

  return null;
end;
$$;

revoke execute on function public.trg_sync_community_pin_endorsement_count()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Reject pins placed at the creator's own residential household location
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
begin
  v_clean_name := btrim(p_name);
  v_clean_neighborhood := btrim(p_neighborhood_name);
  v_clean_address := nullif(btrim(coalesce(p_address_line, '')), '');
  v_clean_notes := btrim(p_notes);
  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  if exists (
    select 1
    from public.users u
    join public.households h on h.id = u.household_id
    where u.id = p_created_by
      and extensions.st_dwithin(h.exact_current_geog, v_point, 75)
  ) then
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

-- ---------------------------------------------------------------------------
-- 4. Refresh expired (>30 days) reports on conflict and re-run quarantine trigger
-- ---------------------------------------------------------------------------
drop trigger if exists trg_community_pin_reports_auto_quarantine on public.community_pin_reports;

create trigger trg_community_pin_reports_auto_quarantine
  after insert or update on public.community_pin_reports
  for each row
  execute function public.trg_auto_quarantine_community_pin();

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
  on conflict (pin_id, reporter_id) do update
  set
    reason_code = excluded.reason_code,
    details = excluded.details,
    created_at = now()
  where public.community_pin_reports.created_at < now() - interval '30 days';

  return jsonb_build_object('reported', true);
end;
$$;

revoke execute on function public.report_community_pin(uuid, text, text) from public, anon;
grant execute on function public.report_community_pin(uuid, text, text) to authenticated;
