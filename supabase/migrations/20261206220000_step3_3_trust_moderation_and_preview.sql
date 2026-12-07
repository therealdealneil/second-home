-- 20261206220000_step3_3_trust_moderation_and_preview.sql
-- Step 3.3: Trust badges, moderation & auto-quarantine, server-backed social
-- mutations, pre-auth blurred preview, GPS heartbeats, and expansion waitlist.

-- ---------------------------------------------------------------------------
-- 1.1 user_reports, moderation_review_queue & auto-quarantine trigger
-- ---------------------------------------------------------------------------
create table public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users (id) on delete cascade,
  reported_user_id uuid not null references public.users (id) on delete cascade,
  reason_code text not null check (reason_code in ('fake_location', 'spam', 'harassment', 'impersonation')),
  details text check (details is null or char_length(details) <= 500),
  created_at timestamptz not null default now(),
  unique (reporter_id, reported_user_id),
  check (reporter_id <> reported_user_id)
);

create index idx_user_reports_reported_created
  on public.user_reports (reported_user_id, created_at desc);

create index idx_user_reports_reporter
  on public.user_reports (reporter_id);

alter table public.user_reports enable row level security;

revoke all on table public.user_reports from public, anon, authenticated;
grant select, insert, update, delete on table public.user_reports to service_role;
grant select (id, reporter_id, reported_user_id, reason_code, details, created_at)
  on public.user_reports to authenticated;

create policy "Reporters can view their own reports"
  on public.user_reports for select
  to authenticated
  using ((select auth.uid()) = reporter_id);

create table public.moderation_review_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  reason text not null,
  verified_local_report_count int not null check (verified_local_report_count >= 1),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create unique index idx_moderation_review_queue_pending_user
  on public.moderation_review_queue (user_id)
  where status = 'pending';

alter table public.moderation_review_queue enable row level security;

revoke all on table public.moderation_review_queue from public, anon, authenticated;
grant select, insert, update, delete on table public.moderation_review_queue to service_role;

create or replace function public.trg_auto_quarantine_reported_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verified_local_count int;
begin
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

create trigger trg_user_reports_auto_quarantine
  after insert on public.user_reports
  for each row
  execute function public.trg_auto_quarantine_reported_user();

-- ---------------------------------------------------------------------------
-- 1.2 hometown_vouches RLS & vouch_count sync trigger
-- ---------------------------------------------------------------------------
grant select (id, voucher_id, vouched_user_id, created_at)
  on public.hometown_vouches to authenticated;

create policy "Vouchers can view their own vouches"
  on public.hometown_vouches for select
  to authenticated
  using ((select auth.uid()) = voucher_id);

create or replace function public.trg_sync_user_vouch_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.users
    set vouch_count = vouch_count + 1
    where id = new.vouched_user_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.users
    set vouch_count = greatest(vouch_count - 1, 0)
    where id = old.vouched_user_id;
    return old;
  end if;
  return null;
end;
$$;

revoke execute on function public.trg_sync_user_vouch_count() from public, anon, authenticated;

create trigger trg_hometown_vouches_sync_count
  after insert or delete on public.hometown_vouches
  for each row
  execute function public.trg_sync_user_vouch_count();

-- ---------------------------------------------------------------------------
-- 1.3 Hometown Visit columns, gps_heartbeats table & find_matching_households
-- ---------------------------------------------------------------------------
alter table public.users
  add column if not exists is_hometown_visit_verified boolean not null default false,
  add column if not exists hometown_visit_verified_at timestamptz;

grant select (is_hometown_visit_verified) on public.users to authenticated;

create or replace function public.find_matching_households(
  p_current_lng double precision,
  p_current_lat double precision,
  p_current_radius_meters double precision,
  p_hometown_lng double precision,
  p_hometown_lat double precision,
  p_hometown_radius_meters double precision,
  p_age_brackets public.age_bracket_enum[] default null,
  p_life_stages public.life_stage_enum[] default null
)
returns table (
  household_id uuid,
  display_label text,
  life_stage public.life_stage_enum,
  neighborhood_name text,
  is_verified_local boolean,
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
  with origin_point as (
    select case
      when p_hometown_lng is not null and p_hometown_lat is not null
        then extensions.st_setsrid(extensions.st_makepoint(p_hometown_lng, p_hometown_lat), 4326)::extensions.geography
      else null
    end as geog
  ),
  dest_point as (
    select extensions.st_setsrid(extensions.st_makepoint(p_current_lng, p_current_lat), 4326)::extensions.geography as geog
  ),
  caller as (
    select (select auth.uid()) as uid
  )
  select
    h.id as household_id,
    h.display_label,
    h.life_stage,
    h.neighborhood_name,
    h.is_verified_local,
    extensions.st_x(h.public_current_geog::extensions.geometry) as public_lng,
    extensions.st_y(h.public_current_geog::extensions.geometry) as public_lat,
    extensions.st_distance(h.public_current_geog, d.geog) as distance_meters,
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
  cross join origin_point o
  cross join caller me_ctx
  where
    me_ctx.uid is not null
    and exists (
      select 1
      from public.users me
      where me.id = me_ctx.uid
        and me.status in ('quarantined', 'active', 'paused')
    )
    and not exists (
      select 1
      from public.users me_hh
      where me_hh.id = me_ctx.uid
        and me_hh.household_id = h.id
    )
    and u.status = 'active'
    -- docs/04 clamps: 25 mi current, 50 mi hometown (when specified), LIMIT 100
    and extensions.st_dwithin(
      h.public_current_geog,
      d.geog,
      least(greatest(coalesce(p_current_radius_meters, 0), 0), 40233)
    )
    and (
      p_life_stages is null
      or cardinality(p_life_stages) = 0
      or h.life_stage = any (p_life_stages)
    )
    and exists (
      select 1
      from public.users match_u
      where match_u.household_id = h.id
        and match_u.status = 'active'
        and (
          p_hometown_radius_meters is null
          or (
            o.geog is not null
            and extensions.st_dwithin(
              match_u.hometown_geog,
              o.geog,
              least(greatest(p_hometown_radius_meters, 0), 80467)
            )
          )
        )
        and (
          p_age_brackets is null
          or cardinality(p_age_brackets) = 0
          or match_u.age_bracket = any (p_age_brackets)
        )
    )
    -- Exclude households if any member has a blocked connection with the caller
    and not exists (
      select 1
      from public.connections c
      join public.users blocked_u on blocked_u.household_id = h.id
      where c.status = 'blocked'
        and (
          (c.requester_id = me_ctx.uid and c.recipient_id = blocked_u.id)
          or (c.recipient_id = me_ctx.uid and c.requester_id = blocked_u.id)
        )
    )
  group by h.id, d.geog
  order by distance_meters asc
  limit 100;
$$;

revoke execute on function public.find_matching_households(
  double precision, double precision, double precision,
  double precision, double precision, double precision,
  public.age_bracket_enum[], public.life_stage_enum[]
) from public, anon;
grant execute on function public.find_matching_households(
  double precision, double precision, double precision,
  double precision, double precision, double precision,
  public.age_bracket_enum[], public.life_stage_enum[]
) to authenticated;

create table public.gps_heartbeats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  heartbeat_type text not null check (heartbeat_type in ('san_antonio_local', 'hometown_visit')),
  distance_meters double precision not null check (distance_meters >= 0),
  recorded_at timestamptz not null default now()
);

create index idx_gps_heartbeats_household_type_time
  on public.gps_heartbeats (household_id, heartbeat_type, recorded_at asc);

create index idx_gps_heartbeats_user_type_time
  on public.gps_heartbeats (user_id, heartbeat_type, recorded_at desc);

alter table public.gps_heartbeats enable row level security;

revoke all on table public.gps_heartbeats from public, anon, authenticated;
grant select, insert, update, delete on table public.gps_heartbeats to service_role;

-- ---------------------------------------------------------------------------
-- 1.4 waitlist_signups (F-17)
-- ---------------------------------------------------------------------------
create table public.waitlist_signups (
  id uuid primary key default gen_random_uuid(),
  metro text not null check (metro in ('Austin, TX', 'Dallas-Fort Worth, TX', 'Houston, TX', 'Other')),
  custom_city text check (custom_city is null or char_length(custom_city) between 2 and 80),
  resolved_city text not null check (char_length(resolved_city) between 2 and 80),
  contact text not null check (char_length(contact) between 3 and 120),
  source text not null default 'mobile' check (source in ('mobile', 'web')),
  user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (contact, resolved_city),
  constraint waitlist_signups_other_requires_custom_city check (metro <> 'Other' or custom_city is not null)
);

create index idx_waitlist_signups_resolved_city
  on public.waitlist_signups (resolved_city, created_at desc);

alter table public.waitlist_signups enable row level security;

revoke all on table public.waitlist_signups from public, anon, authenticated;
grant select, insert, update, delete on table public.waitlist_signups to service_role;

-- ---------------------------------------------------------------------------
-- 1.5 Server-backed social & trust RPCs (authenticated)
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

  if p_action not in ('accept', 'decline') then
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
  on conflict (voucher_id, vouched_user_id) do nothing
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

create or replace function public.report_user(
  p_reported_user_id uuid,
  p_reason_code text,
  p_details text default null
)
returns table (
  report_id uuid,
  already_reported boolean,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_status public.account_status_enum;
  v_details text;
  v_report_id uuid;
  v_created_at timestamptz;
  v_already boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_reported_user_id is null or p_reported_user_id = v_uid then
    raise exception 'Cannot report yourself';
  end if;

  select u.status
  into v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused') then
    raise exception 'Only active or paused users can submit reports';
  end if;

  if not exists (select 1 from public.users u where u.id = p_reported_user_id) then
    raise exception 'Reported user not found';
  end if;

  if p_reason_code not in ('fake_location', 'spam', 'harassment', 'impersonation') then
    raise exception 'Invalid report reason';
  end if;

  v_details := nullif(trim(coalesce(p_details, '')), '');
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'Report details must be 500 characters or fewer';
  end if;

  insert into public.user_reports (
    reporter_id,
    reported_user_id,
    reason_code,
    details
  )
  values (
    v_uid,
    p_reported_user_id,
    p_reason_code,
    v_details
  )
  on conflict (reporter_id, reported_user_id) do nothing
  returning id, user_reports.created_at into v_report_id, v_created_at;

  if v_report_id is null then
    v_already := true;
    select r.id, r.created_at
    into v_report_id, v_created_at
    from public.user_reports r
    where r.reporter_id = v_uid
      and r.reported_user_id = p_reported_user_id;
  end if;

  return query select v_report_id, v_already, v_created_at;
end;
$$;

revoke execute on function public.report_user(uuid, text, text) from public, anon;
grant execute on function public.report_user(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 1.6 Service-role-only RPCs: get_blurred_match_preview & record_gps_heartbeat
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

  with matched as (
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
    order by distance_meters asc
    limit 100
  )
  select
    count(*)::int,
    count(*) filter (where distance_meters <= 3218.688)::int,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'public_lat', public_lat,
          'public_lng', public_lng,
          'member_count', member_count
        )
        order by distance_meters asc
      ),
      '[]'::jsonb
    )
  into v_total_count, v_nearby_2mi_count, v_blurred_pins
  from matched;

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

create or replace function public.record_gps_heartbeat(
  p_user_id uuid,
  p_household_id uuid,
  p_heartbeat_type text,
  p_distance_meters double precision,
  p_recorded_at timestamptz default now()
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
  set last_verified_at = greatest(coalesce(u.last_verified_at, p_recorded_at), p_recorded_at)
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

revoke execute on function public.record_gps_heartbeat(uuid, uuid, text, double precision, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_gps_heartbeat(uuid, uuid, text, double precision, timestamptz)
  to service_role;
