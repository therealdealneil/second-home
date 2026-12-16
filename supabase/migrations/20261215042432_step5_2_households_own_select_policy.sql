-- Allow authenticated users to read safe columns of their own household.
-- Column-level REVOKE/GRANT already restricts exact_current_geog and invite_code.

drop policy if exists "Users can view their own household" on public.households;
create policy "Users can view their own household"
  on public.households
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.household_id = households.id
    )
  );
