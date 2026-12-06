-- Grant backend service_role DML/SELECT privileges on public tables and views
-- so Edge Functions (e.g. activate-account, create-household, join-household) can
-- read and write protected columns without loosening anon/authenticated column locks.

grant select, insert, update, delete on table public.households to service_role;
grant select, insert, update, delete on table public.users to service_role;
grant select, insert, update, delete on table public.connections to service_role;
grant select, insert, update, delete on table public.hometown_vouches to service_role;
grant select, insert, update, delete on table public.gujarat_locations to service_role;
grant select on table public.web_h3_density_view to service_role;
