-- 20261207200000_step3_3_autofix_round4.sql
-- Remediations from CodeRabbit PR #12 Round 4 review:
--   1. Lock both requester and recipient user rows FOR SHARE in deterministic UUID order
--      after acquiring the connection row lock in respond_to_connection_request('accept'),
--      and recheck both statuses are still active/paused.
--   2. Capture v_responded_at with clock_timestamp() immediately before updating
--      public.connections so the 48-hour vouching wait starts after any lock waits.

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
  v_responded_at timestamptz;
  v_locked_user record;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_action is null or p_action not in ('accept', 'decline') then
    raise exception 'Invalid connection action';
  end if;

  select u.household_id, u.status
  into v_caller_household_id, v_caller_status
  from public.users u
  where u.id = v_uid;

  if v_caller_status is null or v_caller_status not in ('active', 'paused') then
    raise exception 'Account must be active to respond to connection requests';
  end if;

  if p_action = 'decline' then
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

    v_next_status := 'declined'::public.connection_status_enum;
  else
    select c.requester_id
    into v_requester_id
    from public.connections c
    where c.id = p_connection_id
      and c.recipient_id = v_uid
      and c.status = 'pending';

    if v_requester_id is null then
      raise exception 'Pending connection request not found';
    end if;

    select u.household_id, u.status
    into v_requester_household_id, v_requester_status
    from public.users u
    where u.id = v_requester_id;

    if v_requester_status is null or v_requester_status not in ('active', 'paused') then
      raise exception 'Requester is not available';
    end if;

    perform pg_advisory_xact_lock(
      hashtextextended(
        'hh_pair:' || least(v_caller_household_id, v_requester_household_id)::text
        || ':' || greatest(v_caller_household_id, v_requester_household_id)::text,
        0
      )
    );

    perform 1
    from public.connections c
    where c.id = p_connection_id
      and c.recipient_id = v_uid
      and c.status = 'pending'
    for update;

    if not found then
      raise exception 'Pending connection request not found';
    end if;

    -- Lock both user rows FOR SHARE in deterministic UUID order to prevent concurrent
    -- quarantine/suspension until acceptance commits, then recheck both statuses.
    v_caller_status := null;
    v_requester_status := null;
    for v_locked_user in
      select u.id, u.status
      from public.users u
      where u.id in (v_uid, v_requester_id)
      order by u.id asc
      for share
    loop
      if v_locked_user.id = v_uid then
        v_caller_status := v_locked_user.status;
      elsif v_locked_user.id = v_requester_id then
        v_requester_status := v_locked_user.status;
      end if;
    end loop;

    if v_caller_status is null or v_caller_status not in ('active', 'paused') then
      raise exception 'Account must be active to respond to connection requests';
    end if;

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
  end if;

  v_responded_at := clock_timestamp();

  update public.connections c
  set status = v_next_status,
      responded_at = v_responded_at
  where c.id = p_connection_id;

  return query select p_connection_id, v_next_status, v_responded_at;
end;
$$;

revoke execute on function public.respond_to_connection_request(uuid, text) from public, anon;
grant execute on function public.respond_to_connection_request(uuid, text) to authenticated;
