-- 20261225143000_unblock_households.sql
-- Track block ownership on public.connections so users can list and unblock
-- households they blocked without letting blocked users see who blocked them
-- or remove someone else's block.

alter table public.connections
  add column if not exists blocked_by uuid references public.users (id) on delete set null;

create index if not exists idx_connections_blocked_by
  on public.connections (blocked_by)
  where status = 'blocked';

-- Lock down blocked_by so a blocked user cannot query who initiated the block.
-- Table-level GRANT SELECT must be revoked first (AGENTS.md guardrail #8).
revoke all on public.connections from anon, authenticated;
grant select (
  id,
  requester_id,
  recipient_id,
  icebreaker_text,
  status,
  created_at,
  responded_at,
  relationship_type
) on public.connections to authenticated;

-- Update block_user to record blocked_by = auth.uid(), without letting a
-- blocked user overwrite ownership of an existing block placed by the other party.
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

  -- Serialize block against concurrent respond_to_connection_request('accept')
  -- and unblock_household on the same household pair.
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
        blocked_by = case
          when c.status = 'blocked'::public.connection_status_enum
            then c.blocked_by
          else v_uid
        end,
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
      blocked_by,
      responded_at
    )
    values (
      v_uid,
      p_target_user_id,
      'blocked'::public.connection_status_enum,
      v_uid,
      now()
    )
    returning id into v_connection_id;
  end if;

  return query select v_connection_id, p_target_user_id, 'blocked'::public.connection_status_enum;
end;
$$;

revoke execute on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

-- List only households that the calling user personally blocked.
-- Never returns exact_current_geog, invite_code, or phone_e164.
create or replace function public.list_blocked_households()
returns table (
  household_id uuid,
  display_label text,
  neighborhood_name text,
  blocked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_status public.account_status_enum;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select u.status
  into v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused', 'quarantined') then
    raise exception 'Caller account is not eligible';
  end if;

  return query
  select
    h.id as household_id,
    h.display_label,
    h.neighborhood_name,
    max(coalesce(c.responded_at, c.created_at)) as blocked_at
  from public.connections c
  join public.users other
    on other.id = case when c.requester_id = v_uid then c.recipient_id else c.requester_id end
  join public.households h
    on h.id = other.household_id
  where c.status = 'blocked'::public.connection_status_enum
    and c.blocked_by = v_uid
  group by h.id, h.display_label, h.neighborhood_name
  order by max(coalesce(c.responded_at, c.created_at)) desc;
end;
$$;

revoke execute on function public.list_blocked_households() from public, anon;
grant execute on function public.list_blocked_households() to authenticated;

-- Remove only block rows initiated by the calling user against the target household.
-- Cleanly resets to unconnected without restoring prior accepted connections or WhatsApp handoffs.
create or replace function public.unblock_household(
  p_target_household_id uuid
)
returns table (
  unblocked_household_id uuid,
  removed_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller_household_id uuid;
  v_caller_status public.account_status_enum;
  v_removed integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_target_household_id is null then
    raise exception 'Target household is required';
  end if;

  select u.household_id, u.status
  into v_caller_household_id, v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused', 'quarantined') then
    raise exception 'Caller account is not eligible';
  end if;

  if v_caller_household_id is null then
    raise exception 'Caller household not found';
  end if;

  if p_target_household_id = v_caller_household_id then
    raise exception 'Cannot unblock your own household';
  end if;

  -- Serialize with block_user and respond_to_connection_request on the same household pair.
  perform pg_advisory_xact_lock(
    hashtextextended(
      'hh_pair:' || least(v_caller_household_id, p_target_household_id)::text
      || ':' || greatest(v_caller_household_id, p_target_household_id)::text,
      0
    )
  );

  delete from public.connections c
  where c.status = 'blocked'::public.connection_status_enum
    and c.blocked_by = v_uid
    and (
      (c.requester_id = v_uid and exists (
        select 1 from public.users u
        where u.id = c.recipient_id and u.household_id = p_target_household_id
      ))
      or
      (c.recipient_id = v_uid and exists (
        select 1 from public.users u
        where u.id = c.requester_id and u.household_id = p_target_household_id
      ))
    );

  get diagnostics v_removed = row_count;

  return query select p_target_household_id, v_removed;
end;
$$;

revoke execute on function public.unblock_household(uuid) from public, anon;
grant execute on function public.unblock_household(uuid) to authenticated;
