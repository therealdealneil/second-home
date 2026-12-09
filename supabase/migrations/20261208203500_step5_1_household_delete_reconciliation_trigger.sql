-- 20261208203500_step5_1_household_delete_reconciliation_trigger.sql
-- Atomically reconcile household ownership or delete orphaned households inside the
-- same database transaction whenever a public.users row is deleted (e.g. via
-- auth.admin.deleteUser cascade).

create or replace function public.trg_reconcile_household_after_user_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household_exists boolean;
  v_next_admin_id uuid;
begin
  -- Serialize against concurrent member deletions or household modifications.
  select exists (
    select 1
    from public.households h
    where h.id = old.household_id
    for update
  )
  into v_household_exists;

  if not v_household_exists then
    return old;
  end if;

  if not exists (
    select 1
    from public.users u
    where u.household_id = old.household_id
  ) then
    delete from public.households h
    where h.id = old.household_id
      and not exists (
        select 1
        from public.users u
        where u.household_id = h.id
      );
    return old;
  end if;

  if old.is_household_admin and not exists (
    select 1
    from public.users u
    where u.household_id = old.household_id
      and u.is_household_admin = true
  ) then
    select u.id
    into v_next_admin_id
    from public.users u
    where u.household_id = old.household_id
    order by u.created_at asc, u.id asc
    limit 1;

    if v_next_admin_id is not null then
      update public.users
      set is_household_admin = true
      where id = v_next_admin_id
        and household_id = old.household_id;
    end if;
  end if;

  return old;
end;
$$;

create trigger trg_users_reconcile_household_after_delete
after delete on public.users
for each row
execute function public.trg_reconcile_household_after_user_delete();
