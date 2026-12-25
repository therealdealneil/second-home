-- 20261225193257_profile_enrichment_and_avatars.sql
-- Option A2: Rich optional profile fields, anti-URL/phone CHECK constraints,
-- Supabase Storage `avatars` bucket with owner-scoped RLS, quarantined-caller
-- masking across discovery/connection RPCs, and atomic update_my_profile RPC.

-- ---------------------------------------------------------------------------
-- 1. Profile enrichment enums (keep in sync with packages/shared/src/enums.ts)
-- ---------------------------------------------------------------------------
create type public.years_in_metro_enum as enum (
  'under_1_year',
  '1_to_3_years',
  '3_to_10_years',
  '10_plus_years'
);

create type public.profession_field_enum as enum (
  'tech_engineering',
  'healthcare',
  'business_finance',
  'education',
  'student',
  'homemaker_family',
  'retired',
  'other'
);

-- ---------------------------------------------------------------------------
-- 2. New profile columns, defense-in-depth CHECK constraints, column SELECT grants
-- ---------------------------------------------------------------------------
alter table public.users
  add column bio text,
  add column years_in_metro public.years_in_metro_enum,
  add column profession_field public.profession_field_enum,
  add column alma_mater text;

-- Sanitize any pre-existing rows before adding CHECK constraints.
update public.users
set avatar_url = null
where avatar_url is not null
  and (char_length(avatar_url) > 512 or avatar_url !~ '^https://[^[:space:][:cntrl:]]+$');

update public.users
set first_name = 'Neighbor'
where char_length(btrim(first_name)) not between 1 and 60
  or first_name ~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'
  or regexp_replace(
       regexp_replace(first_name, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
       E'[+(). \\t\\r\\n\\u00A0-]',
       '',
       'g'
     ) ~ '[0-9]{10,}';

update public.households
set display_label = null
where display_label is not null
  and (
    char_length(btrim(display_label)) not between 1 and 80
    or display_label ~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'
    or regexp_replace(
         regexp_replace(display_label, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
         E'[+(). \\t\\r\\n\\u00A0-]',
         '',
         'g'
       ) ~ '[0-9]{10,}'
  );

-- Reuse the exact anti-URL and hardened anti-phone patterns from public.connections.
alter table public.users
  add constraint users_bio_len check (bio is null or char_length(bio) <= 160),
  add constraint users_bio_no_links check (
    bio is null
    or bio !~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'
  ),
  add constraint users_bio_no_phone check (
    bio is null
    or regexp_replace(
         regexp_replace(bio, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
         E'[+(). \\t\\r\\n\\u00A0-]',
         '',
         'g'
       ) !~ '[0-9]{10,}'
  ),
  add constraint users_alma_mater_len check (alma_mater is null or char_length(alma_mater) <= 60),
  add constraint users_alma_mater_no_links check (
    alma_mater is null
    or alma_mater !~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'
  ),
  add constraint users_alma_mater_no_phone check (
    alma_mater is null
    or regexp_replace(
         regexp_replace(alma_mater, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
         E'[+(). \\t\\r\\n\\u00A0-]',
         '',
         'g'
       ) !~ '[0-9]{10,}'
  ),
  add constraint users_first_name_len check (char_length(btrim(first_name)) between 1 and 60),
  add constraint users_first_name_no_links check (
    first_name !~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'
  ),
  add constraint users_first_name_no_phone check (
    regexp_replace(
      regexp_replace(first_name, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
      E'[+(). \\t\\r\\n\\u00A0-]',
      '',
      'g'
    ) !~ '[0-9]{10,}'
  ),
  add constraint users_avatar_url_https check (
    avatar_url is null
    or (char_length(avatar_url) <= 512 and avatar_url ~ '^https://[^[:space:][:cntrl:]]+$')
  );

alter table public.households
  add constraint households_display_label_len check (
    display_label is null
    or char_length(btrim(display_label)) between 1 and 80
  ),
  add constraint households_display_label_no_links check (
    display_label is null
    or display_label !~* '(https?://|(^|[^a-z0-9])(wa|t)\.me)'
  ),
  add constraint households_display_label_no_phone check (
    display_label is null
    or regexp_replace(
         regexp_replace(display_label, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
         E'[+(). \\t\\r\\n\\u00A0-]',
         '',
         'g'
       ) !~ '[0-9]{10,}'
  );

-- Explicit safe column grant ONLY (table-level grants remain revoked).
-- Never grant exact_current_geog, phone_e164, or invite_code.
-- Clients update profiles exclusively through public.update_my_profile()
-- (keeping whatsapp_alerts_opt_in directly updatable).
grant select (bio, years_in_metro, profession_field, alma_mater) on public.users to authenticated;
revoke update (first_name, avatar_url, age_bracket, interests) on public.users from authenticated;

-- Close direct PostgREST SELECT on other users' rows so quarantined-caller masking
-- and block checks enforced in SECURITY DEFINER RPCs cannot be bypassed.
drop policy if exists "Active users are viewable by authenticated users" on public.users;
drop policy if exists "Users can view own profile" on public.users;
create policy "Users can view own profile"
  on public.users for select
  to authenticated
  using ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- 3. Supabase Storage `avatars` bucket & owner-scoped RLS on storage.objects
--    (SVG/HTML intentionally disallowed; 2 MiB max; public CDN reads only)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Avatars owner can list own objects" on storage.objects;
create policy "Avatars owner can list own objects"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Avatars active owner can upload" on storage.objects;
create policy "Avatars active owner can upload"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.status in ('active', 'paused')
    )
  );

drop policy if exists "Avatars active owner can update" on storage.objects;
create policy "Avatars active owner can update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.status in ('active', 'paused')
    )
  )
  with check (
    bucket_id = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.status in ('active', 'paused')
    )
  );

drop policy if exists "Avatars owner can delete own objects" on storage.objects;
create policy "Avatars owner can delete own objects"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- 4. Update find_matching_households with profile fields & quarantined masking
-- ---------------------------------------------------------------------------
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
    select me.id as uid, me.status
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
    extensions.st_x(h.public_current_geog::extensions.geometry) as public_lng,
    extensions.st_y(h.public_current_geog::extensions.geometry) as public_lat,
    extensions.st_distance(h.public_current_geog, d.geog) as distance_meters,
    jsonb_agg(
      jsonb_build_object(
        'user_id', u.id,
        'first_name', u.first_name,
        'avatar_url', case when me_ctx.status = 'quarantined' then null else u.avatar_url end,
        'age_bracket', u.age_bracket,
        'hometown_name', u.hometown_name,
        'hometown_district', u.hometown_district,
        'hometown_lat', extensions.st_y(u.hometown_geog::extensions.geometry),
        'hometown_lng', extensions.st_x(u.hometown_geog::extensions.geometry),
        'vouch_count', u.vouch_count,
        'is_hometown_visit_verified', u.is_hometown_visit_verified,
        'interests', u.interests,
        'bio', case when me_ctx.status = 'quarantined' then null else u.bio end,
        'years_in_metro', u.years_in_metro,
        'profession_field', u.profession_field,
        'alma_mater', case when me_ctx.status = 'quarantined' then null else u.alma_mater end
      )
      order by u.is_household_admin desc, u.created_at asc, u.id asc
    ) as members
  from public.households h
  join public.users u on u.household_id = h.id
  cross join dest_point d
  cross join origin_point o
  cross join caller me_ctx
  where
    not exists (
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

-- ---------------------------------------------------------------------------
-- 5. Update list_my_connections(p_status, p_limit, p_offset) with interests +
--    profile fields & quarantined masking (preserving 20261225030000 pagination)
--    Drop both legacy 0-arg and 3-arg signatures because RETURNS TABLE changed.
-- ---------------------------------------------------------------------------
drop function if exists public.list_my_connections();
drop function if exists public.list_my_connections(public.connection_status_enum, integer, integer);

create function public.list_my_connections(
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
  counterpart_public_lng double precision,
  counterpart_interests text[],
  counterpart_bio text,
  counterpart_years_in_metro public.years_in_metro_enum,
  counterpart_profession_field public.profession_field_enum,
  counterpart_alma_mater text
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
    select me.id as uid, me.household_id, me.status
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
      case when me_ctx.status = 'quarantined' then null else other.avatar_url end as counterpart_avatar_url,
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
      other.interests as counterpart_interests,
      case when me_ctx.status = 'quarantined' then null else other.bio end as counterpart_bio,
      other.years_in_metro as counterpart_years_in_metro,
      other.profession_field as counterpart_profession_field,
      case when me_ctx.status = 'quarantined' then null else other.alma_mater end as counterpart_alma_mater,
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
    r.counterpart_public_lng,
    r.counterpart_interests,
    r.counterpart_bio,
    r.counterpart_years_in_metro,
    r.counterpart_profession_field,
    r.counterpart_alma_mater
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

-- ---------------------------------------------------------------------------
-- 6. Update list_my_connected_households with profile fields & masking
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
    select me.id as uid, me.household_id, me.status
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
        'avatar_url', case when me_ctx.status = 'quarantined' then null else u.avatar_url end,
        'age_bracket', u.age_bracket,
        'hometown_name', u.hometown_name,
        'hometown_district', u.hometown_district,
        'hometown_lat', extensions.st_y(u.hometown_geog::extensions.geometry),
        'hometown_lng', extensions.st_x(u.hometown_geog::extensions.geometry),
        'vouch_count', u.vouch_count,
        'is_hometown_visit_verified', u.is_hometown_visit_verified,
        'interests', u.interests,
        'bio', case when me_ctx.status = 'quarantined' then null else u.bio end,
        'years_in_metro', u.years_in_metro,
        'profession_field', u.profession_field,
        'alma_mater', case when me_ctx.status = 'quarantined' then null else u.alma_mater end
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

-- ---------------------------------------------------------------------------
-- 7. Atomic update_my_profile RPC (admin-gated household edits, full validation)
-- ---------------------------------------------------------------------------
create or replace function public.update_my_profile(
  p_first_name text,
  p_avatar_url text default null,
  p_age_bracket public.age_bracket_enum default null,
  p_interests text[] default '{}',
  p_bio text default null,
  p_years_in_metro public.years_in_metro_enum default null,
  p_profession_field public.profession_field_enum default null,
  p_alma_mater text default null,
  p_update_household boolean default false,
  p_display_label text default null,
  p_life_stage public.life_stage_enum default null
)
returns table (
  user_id uuid,
  household_id uuid,
  is_household_admin boolean,
  first_name text,
  avatar_url text,
  age_bracket public.age_bracket_enum,
  interests text[],
  bio text,
  years_in_metro public.years_in_metro_enum,
  profession_field public.profession_field_enum,
  alma_mater text,
  display_label text,
  life_stage public.life_stage_enum
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household_id uuid;
  v_is_admin boolean;
  v_status public.account_status_enum;
  v_first_name text;
  v_avatar_url text;
  v_bio text;
  v_alma_mater text;
  v_display_label text;
  v_life_stage public.life_stage_enum;
  v_clean_interests text[] := '{}';
  v_item text;
  v_link_pattern constant text := '(https?://|(^|[^a-z0-9])(wa|t)\.me)';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select u.household_id, u.is_household_admin, u.status
  into v_household_id, v_is_admin, v_status
  from public.users u
  where u.id = v_uid
  for update;

  if v_status is null then
    raise exception 'User profile not found';
  end if;

  if v_status not in ('active', 'paused') then
    raise exception 'Profile editing is only available for active or paused accounts';
  end if;

  v_first_name := btrim(coalesce(p_first_name, ''));
  if char_length(v_first_name) < 1 or char_length(v_first_name) > 60 then
    raise exception 'First name must be between 1 and 60 characters';
  end if;
  if v_first_name ~* v_link_pattern
     or regexp_replace(
          regexp_replace(v_first_name, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
          E'[+(). \\t\\r\\n\\u00A0-]',
          '',
          'g'
        ) ~ '[0-9]{10,}' then
    raise exception 'Links and phone numbers are not allowed in first name';
  end if;

  v_avatar_url := nullif(btrim(coalesce(p_avatar_url, '')), '');
  if v_avatar_url is not null
     and (char_length(v_avatar_url) > 512 or v_avatar_url !~ '^https://[^[:space:][:cntrl:]]+$') then
    raise exception 'Avatar URL must be a valid https:// URL under 512 characters';
  end if;

  v_bio := nullif(btrim(coalesce(p_bio, '')), '');
  if v_bio is not null then
    if char_length(v_bio) > 160 then
      raise exception 'Bio must be 160 characters or fewer';
    end if;
    if v_bio ~* v_link_pattern
       or regexp_replace(
            regexp_replace(v_bio, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
            E'[+(). \\t\\r\\n\\u00A0-]',
            '',
            'g'
          ) ~ '[0-9]{10,}' then
      raise exception 'Links and phone numbers are not allowed in bio';
    end if;
  end if;

  v_alma_mater := nullif(btrim(coalesce(p_alma_mater, '')), '');
  if v_alma_mater is not null then
    if char_length(v_alma_mater) > 60 then
      raise exception 'School or college must be 60 characters or fewer';
    end if;
    if v_alma_mater ~* v_link_pattern
       or regexp_replace(
            regexp_replace(v_alma_mater, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
            E'[+(). \\t\\r\\n\\u00A0-]',
            '',
            'g'
          ) ~ '[0-9]{10,}' then
      raise exception 'Links and phone numbers are not allowed in school or college';
    end if;
  end if;

  if p_interests is not null then
    foreach v_item in array p_interests loop
      v_item := btrim(coalesce(v_item, ''));
      if char_length(v_item) = 0 then
        continue;
      end if;
      if char_length(v_item) > 40 then
        raise exception 'Each interest must be 40 characters or fewer';
      end if;
      if v_item ~* v_link_pattern
         or regexp_replace(
              regexp_replace(v_item, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
              E'[+(). \\t\\r\\n\\u00A0-]',
              '',
              'g'
            ) ~ '[0-9]{10,}' then
        raise exception 'Links and phone numbers are not allowed in interests';
      end if;
      if not (v_item = any (v_clean_interests)) then
        v_clean_interests := array_append(v_clean_interests, v_item);
      end if;
    end loop;
  end if;

  if coalesce(cardinality(v_clean_interests), 0) > 5 then
    raise exception 'Select up to 5 interests';
  end if;

  update public.users u
  set
    first_name = v_first_name,
    avatar_url = v_avatar_url,
    age_bracket = p_age_bracket,
    interests = v_clean_interests,
    bio = v_bio,
    years_in_metro = p_years_in_metro,
    profession_field = p_profession_field,
    alma_mater = v_alma_mater
  where u.id = v_uid;

  if coalesce(p_update_household, false) then
    if not v_is_admin then
      raise exception 'Only a household admin can edit household details';
    end if;

    v_display_label := nullif(btrim(coalesce(p_display_label, '')), '');
    if v_display_label is not null then
      if char_length(v_display_label) > 80 then
        raise exception 'Household name must be 80 characters or fewer';
      end if;
      if v_display_label ~* v_link_pattern
         or regexp_replace(
              regexp_replace(v_display_label, '(?:^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])', ' ', 'g'),
              E'[+(). \\t\\r\\n\\u00A0-]',
              '',
              'g'
            ) ~ '[0-9]{10,}' then
        raise exception 'Links and phone numbers are not allowed in household name';
      end if;
    end if;

    update public.households h
    set
      display_label = v_display_label,
      life_stage = p_life_stage,
      updated_at = now()
    where h.id = v_household_id
    returning h.display_label, h.life_stage
    into v_display_label, v_life_stage;
  else
    select h.display_label, h.life_stage
    into v_display_label, v_life_stage
    from public.households h
    where h.id = v_household_id;
  end if;

  return query select
    v_uid,
    v_household_id,
    v_is_admin,
    v_first_name,
    v_avatar_url,
    p_age_bracket,
    v_clean_interests,
    v_bio,
    p_years_in_metro,
    p_profession_field,
    v_alma_mater,
    v_display_label,
    v_life_stage;
end;
$$;

revoke execute on function public.update_my_profile(
  text, text, public.age_bracket_enum, text[], text,
  public.years_in_metro_enum, public.profession_field_enum, text,
  boolean, text, public.life_stage_enum
) from public, anon;

grant execute on function public.update_my_profile(
  text, text, public.age_bracket_enum, text[], text,
  public.years_in_metro_enum, public.profession_field_enum, text,
  boolean, text, public.life_stage_enum
) to authenticated;
