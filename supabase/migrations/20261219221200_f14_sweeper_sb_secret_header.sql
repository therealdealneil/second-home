-- 20261219221200_f14_sweeper_sb_secret_header.sql
-- Support both sb_secret_... (via apikey header) and legacy service_role JWT (via Authorization Bearer)
-- in public.invoke_match_alert_sweeper().

create or replace function public.invoke_match_alert_sweeper()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supabase_url text;
  v_service_role_key text;
  v_headers jsonb;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;

  if to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  execute $q$
    select decrypted_secret
    from vault.decrypted_secrets
    where name = 'supabase_url'
    limit 1
  $q$ into v_supabase_url;

  execute $q$
    select decrypted_secret
    from vault.decrypted_secrets
    where name = 'service_role_key'
    limit 1
  $q$ into v_service_role_key;

  if v_supabase_url is null or v_service_role_key is null then
    return;
  end if;

  if v_service_role_key like 'sb_secret_%' then
    v_headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_service_role_key
    );
  else
    v_headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_role_key
    );
  end if;

  perform net.http_post(
    url := rtrim(v_supabase_url, '/') || '/functions/v1/dispatch-match-alerts',
    headers := v_headers,
    body := '{"mode":"sweep"}'::jsonb
  );
exception
  when others then
    -- Non-fatal: cron sweeper will retry on next tick if Vault/pg_net is unconfigured.
    null;
end;
$$;

revoke all on function public.invoke_match_alert_sweeper()
  from public, anon, authenticated;
grant execute on function public.invoke_match_alert_sweeper()
  to service_role;
