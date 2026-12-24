-- Remediate pre-existing Supabase security advisor findings on Second Home.
--
-- 1. security_definer_view (ERROR):
--    public.web_h3_density_view and public.web_h3_cell_totals_view are queried
--    exclusively by the service_role-backed `web-h3-density` Edge Function (which
--    also enforces Upstash IP rate limiting and defensive k-anonymity >= 2).
--    Revoking direct anon/authenticated access matches public.web_community_pins_view
--    and prevents clients from bypassing Edge Function rate limits via PostgREST.
--
-- 2. anon_security_definer_function_executable & authenticated_security_definer_function_executable (WARN):
--    public.rls_auto_enable() (event trigger) and
--    public.trg_reconcile_household_after_user_delete() (table trigger) are never
--    meant to be invoked via /rest/v1/rpc. Revoking EXECUTE from public, anon,
--    and authenticated leaves trigger execution unaffected (triggers execute as
--    their owner).

revoke all on public.web_h3_density_view from public, anon, authenticated;
grant select on public.web_h3_density_view to service_role;

revoke all on public.web_h3_cell_totals_view from public, anon, authenticated;
grant select on public.web_h3_cell_totals_view to service_role;

revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
revoke execute on function public.trg_reconcile_household_after_user_delete() from public, anon, authenticated;
