-- =============================================================================
-- Bound unique interest accumulation inside update_my_profile loop
-- Raises immediately when a 6th distinct non-empty interest is encountered.
-- =============================================================================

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
        if coalesce(cardinality(v_clean_interests), 0) >= 5 then
          raise exception 'Select up to 5 interests';
        end if;
        v_clean_interests := array_append(v_clean_interests, v_item);
      end if;
    end loop;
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
