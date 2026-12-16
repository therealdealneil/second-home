-- 20261209000000_step5_2_household_invite_rpc.sql
-- Step 5.2: Allow an authenticated household admin to retrieve their own household's
-- invite_code via a SECURITY DEFINER RPC while keeping households.invite_code revoked
-- from table-level SELECT grants (Guardrail #8).

create or replace function public.get_my_household_invite_code()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invite_code text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select h.invite_code
  into v_invite_code
  from public.users u
  join public.households h on h.id = u.household_id
  where u.id = v_uid
    and u.is_household_admin = true
    and u.status in ('active', 'paused');

  return v_invite_code;
end;
$$;

revoke all on function public.get_my_household_invite_code() from public, anon;
grant execute on function public.get_my_household_invite_code() to authenticated;
