-- 20261225143000_unblock_households.sql
-- Track independent per-user block ownership in public.user_blocks so mutual
-- blocks never overwrite each other, and invalidate surviving connections when
-- unblocking a household.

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

-- Independent per-user block ownership table (accessed strictly via SECURITY DEFINER RPCs).
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.users (id) on delete cascade,
  blocked_user_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_user_id),
  check (blocker_id <> blocked_user_id)
);

create index if not exists idx_user_blocks_blocked_user
  on public.user_blocks (blocked_user_id);

alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;

-- Update block_user to record independent ownership in public.user_blocks and
-- keep connections.status = 'blocked' in sync.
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

  insert into public.user_blocks (blocker_id, blocked_user_id)
  values (v_uid, p_target_user_id)
  on conflict on constraint user_blocks_pkey do nothing;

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
    max(ub.created_at) as blocked_at
  from public.user_blocks ub
  join public.users other
    on other.id = ub.blocked_user_id
  join public.households h
    on h.id = other.household_id
  where ub.blocker_id = v_uid
  group by h.id, h.display_label, h.neighborhood_name
  order by max(ub.created_at) desc;
end;
$$;

revoke execute on function public.list_blocked_households() from public, anon;
grant execute on function public.list_blocked_households() to authenticated;

-- Remove only block records initiated by the calling user against the target household.
-- Invalidates any surviving pending/accepted connections between the caller and the
-- target household, and preserves any reverse blocks owned by the other user.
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

  -- Remove only the caller's own block ownership records for the target household.
  delete from public.user_blocks ub
  where ub.blocker_id = v_uid
    and exists (
      select 1 from public.users u
      where u.id = ub.blocked_user_id and u.household_id = p_target_household_id
    );

  get diagnostics v_removed = row_count;

  -- Invalidate any surviving pending/accepted connections between the caller
  -- and target household, and household-wide when no blocks remain between them,
  -- so unblocking never restores prior connections or WhatsApp handoffs.
  delete from public.connections c
  where c.status in (
      'pending'::public.connection_status_enum,
      'accepted'::public.connection_status_enum
    )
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
      or (
        not exists (
          select 1
          from public.user_blocks ub
          join public.users u_blocker on u_blocker.id = ub.blocker_id
          join public.users u_blocked on u_blocked.id = ub.blocked_user_id
          where (
            u_blocker.household_id = v_caller_household_id
            and u_blocked.household_id = p_target_household_id
          ) or (
            u_blocker.household_id = p_target_household_id
            and u_blocked.household_id = v_caller_household_id
          )
        )
        and (
          (exists (
            select 1 from public.users u1 where u1.id = c.requester_id and u1.household_id = v_caller_household_id
          ) and exists (
            select 1 from public.users u2 where u2.id = c.recipient_id and u2.household_id = p_target_household_id
          ))
          or
          (exists (
            select 1 from public.users u1 where u1.id = c.requester_id and u1.household_id = p_target_household_id
          ) and exists (
            select 1 from public.users u2 where u2.id = c.recipient_id and u2.household_id = v_caller_household_id
          ))
        )
      )
    );

  -- Remove blocked connection rows between the caller and target household members
  -- whenever neither side has a remaining user_blocks entry.
  delete from public.connections c
  where c.status = 'blocked'::public.connection_status_enum
    and (
      (c.requester_id = v_uid and exists (
        select 1 from public.users u
        where u.id = c.recipient_id
          and u.household_id = p_target_household_id
          and not exists (
            select 1 from public.user_blocks ub
            where ub.blocker_id = v_uid and ub.blocked_user_id = u.id
          )
          and not exists (
            select 1 from public.user_blocks rev
            where rev.blocker_id = u.id and rev.blocked_user_id = v_uid
          )
      ))
      or
      (c.recipient_id = v_uid and exists (
        select 1 from public.users u
        where u.id = c.requester_id
          and u.household_id = p_target_household_id
          and not exists (
            select 1 from public.user_blocks ub
            where ub.blocker_id = v_uid and ub.blocked_user_id = u.id
          )
          and not exists (
            select 1 from public.user_blocks rev
            where rev.blocker_id = u.id and rev.blocked_user_id = v_uid
          )
      ))
    );

  -- If a reverse user_blocks entry still exists for a surviving row, reassign
  -- blocked_by to the remaining blocker so they can still unblock it later.
  update public.connections c
  set blocked_by = case
    when c.requester_id = v_uid then c.recipient_id
    else c.requester_id
  end
  where c.status = 'blocked'::public.connection_status_enum
    and (c.blocked_by is null or c.blocked_by = v_uid)
    and (
      (c.requester_id = v_uid and exists (
        select 1 from public.users u
        join public.user_blocks rev
          on rev.blocker_id = u.id and rev.blocked_user_id = v_uid
        where u.id = c.recipient_id and u.household_id = p_target_household_id
      ))
      or
      (c.recipient_id = v_uid and exists (
        select 1 from public.users u
        join public.user_blocks rev
          on rev.blocker_id = u.id and rev.blocked_user_id = v_uid
        where u.id = c.requester_id and u.household_id = p_target_household_id
      ))
    );

  return query select p_target_household_id, v_removed;
end;
$$;

revoke execute on function public.unblock_household(uuid) from public, anon;
grant execute on function public.unblock_household(uuid) to authenticated;
