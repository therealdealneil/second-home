-- 20261215221500_f14_match_alert_triggers_and_sweeper.sql
-- F-14 Match Alerts:
-- 1. Track retry attempt counts on match_alert_deliveries and cap retries.
-- 2. Add rescan_requested flag + reset/request rescan RPCs for join-household / activate-account.
-- 3. Add find_pending_match_alert_households RPC for sweeping interrupted or failed dispatches.
-- 4. Schedule pg_cron + pg_net sweeper when extensions and Vault secrets are available.

alter table public.match_alert_deliveries
  add column if not exists attempt_count integer not null default 1
    check (attempt_count >= 1),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_match_alert_deliveries_failed_retry
  on public.match_alert_deliveries (trigger_household_id, created_at)
  where status = 'failed';

create or replace function public.trg_match_alert_deliveries_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  if old.status = 'failed' then
    new.attempt_count := coalesce(old.attempt_count, 1) + 1;
  end if;
  return new;
end;
$$;

revoke all on function public.trg_match_alert_deliveries_before_update()
  from public, anon, authenticated;

drop trigger if exists trg_match_alert_deliveries_bump_attempt on public.match_alert_deliveries;
create trigger trg_match_alert_deliveries_bump_attempt
  before update on public.match_alert_deliveries
  for each row
  execute function public.trg_match_alert_deliveries_before_update();

alter table public.match_alert_dispatch_state
  add column if not exists rescan_requested boolean not null default false;

create or replace function public.request_match_alert_rescan(
  p_household_id uuid
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.match_alert_dispatch_state (
    trigger_household_id,
    last_cursor_user_id,
    primary_completed_at,
    rescan_requested,
    updated_at
  )
  values (
    p_household_id,
    null,
    null,
    true,
    now()
  )
  on conflict (trigger_household_id) do update
  set
    last_cursor_user_id = null,
    primary_completed_at = null,
    rescan_requested = true,
    updated_at = now();
$$;

revoke all on function public.request_match_alert_rescan(uuid)
  from public, anon, authenticated;
grant execute on function public.request_match_alert_rescan(uuid)
  to service_role;

create or replace function public.reset_match_alert_dispatch_cursor(
  p_household_id uuid,
  p_lock_owner text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.match_alert_dispatch_state
  set
    last_cursor_user_id = null,
    primary_completed_at = null,
    rescan_requested = false,
    updated_at = now()
  where trigger_household_id = p_household_id
    and lock_owner = p_lock_owner;
$$;

revoke all on function public.reset_match_alert_dispatch_cursor(uuid, text)
  from public, anon, authenticated;
grant execute on function public.reset_match_alert_dispatch_cursor(uuid, text)
  to service_role;

create or replace function public.trg_users_rescan_on_quarantine_activate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'quarantined' and new.status = 'active' and new.household_id is not null then
    perform public.request_match_alert_rescan(new.household_id);
  end if;
  return new;
end;
$$;

revoke all on function public.trg_users_rescan_on_quarantine_activate()
  from public, anon, authenticated;

drop trigger if exists trg_users_quarantine_activate_rescan on public.users;
create trigger trg_users_quarantine_activate_rescan
  after update of status on public.users
  for each row
  execute function public.trg_users_rescan_on_quarantine_activate();

create or replace function public.find_whatsapp_match_alert_recipients(
  p_household_id uuid,
  p_after_user_id uuid default null,
  p_retry_failed boolean default false
)
returns table (
  user_id uuid,
  first_name text,
  phone_e164 text,
  whatsapp_alerts_opt_in boolean,
  hometown_district text,
  neighborhood_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with trigger_hh as (
    select
      h.id,
      h.public_current_geog,
      coalesce(h.neighborhood_name, 'San Antonio') as neighborhood_name
    from public.households h
    where h.id = p_household_id
  ),
  trigger_hometowns as (
    select distinct
      lower(u.hometown_name) as hometown_name_norm,
      u.hometown_district
    from public.users u
    where u.household_id = p_household_id
      and u.status = 'active'
  )
  select
    r.id as user_id,
    r.first_name,
    r.phone_e164,
    r.whatsapp_alerts_opt_in,
    r.hometown_district,
    t.neighborhood_name
  from trigger_hh t
  join public.households rh on rh.id <> t.id
  join public.users r on r.household_id = rh.id
  join trigger_hometowns th
    on th.hometown_name_norm = lower(r.hometown_name)
    and th.hometown_district = r.hometown_district
  where r.status = 'active'
    and (p_after_user_id is null or r.id > p_after_user_id)
    and extensions.st_dwithin(rh.public_current_geog, t.public_current_geog, 16093.44)
    and not exists (
      select 1
      from public.connections c
      join public.users tu on tu.household_id = t.id
      where c.status = 'blocked'
        and (
          (c.requester_id = r.id and c.recipient_id = tu.id)
          or (c.requester_id = tu.id and c.recipient_id = r.id)
        )
    )
    and (
      (
        not p_retry_failed
        and not exists (
          select 1
          from public.match_alert_deliveries d
          where d.recipient_user_id = r.id
            and d.trigger_household_id = t.id
        )
      )
      or (
        p_retry_failed
        and exists (
          select 1
          from public.match_alert_deliveries d
          where d.recipient_user_id = r.id
            and d.trigger_household_id = t.id
            and d.status = 'failed'
            and d.attempt_count < 5
            and d.created_at > now() - interval '7 days'
            and (
              (
                d.channel = 'push'
                and exists (
                  select 1
                  from public.device_push_tokens pt
                  where pt.user_id = r.id
                )
              )
              or (
                d.channel = 'whatsapp'
                and r.whatsapp_alerts_opt_in = true
              )
            )
        )
      )
    )
  order by r.id asc
  limit 100;
$$;

revoke all on function public.find_whatsapp_match_alert_recipients(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.find_whatsapp_match_alert_recipients(uuid, uuid, boolean)
  to service_role;

create or replace function public.find_pending_match_alert_households(
  p_limit integer default 25
)
returns table (
  household_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with candidates as (
    select
      s.trigger_household_id as household_id,
      s.updated_at as sort_ts
    from public.match_alert_dispatch_state s
    where (s.primary_completed_at is null or s.rescan_requested = true)
      and (s.locked_until is null or s.locked_until < now())

    union

    select
      d.trigger_household_id as household_id,
      coalesce(s.updated_at, min(d.updated_at)) as sort_ts
    from public.match_alert_deliveries d
    join public.households t on t.id = d.trigger_household_id
    join public.users r on r.id = d.recipient_user_id
    join public.households rh on rh.id = r.household_id
    left join public.match_alert_dispatch_state s
      on s.trigger_household_id = d.trigger_household_id
    where d.status = 'failed'
      and d.attempt_count < 5
      and d.created_at > now() - interval '7 days'
      and r.status = 'active'
      and (
        (
          d.channel = 'push'
          and exists (
            select 1
            from public.device_push_tokens pt
            where pt.user_id = r.id
          )
        )
        or (
          d.channel = 'whatsapp'
          and r.whatsapp_alerts_opt_in = true
        )
      )
      and rh.id <> t.id
      and extensions.st_dwithin(rh.public_current_geog, t.public_current_geog, 16093.44)
      and exists (
        select 1
        from public.users tu
        where tu.household_id = t.id
          and tu.status = 'active'
          and lower(tu.hometown_name) = lower(r.hometown_name)
          and tu.hometown_district = r.hometown_district
      )
      and not exists (
        select 1
        from public.connections c
        join public.users tu on tu.household_id = t.id
        where c.status = 'blocked'
          and (
            (c.requester_id = r.id and c.recipient_id = tu.id)
            or (c.requester_id = tu.id and c.recipient_id = r.id)
          )
      )
      and (s.trigger_household_id is null or s.locked_until is null or s.locked_until < now())
    group by d.trigger_household_id, s.updated_at
  ),
  deduped as (
    select
      c.household_id,
      min(c.sort_ts) as oldest_ts
    from candidates c
    group by c.household_id
  )
  select d.household_id
  from deduped d
  order by d.oldest_ts asc
  limit least(greatest(coalesce(p_limit, 25), 1), 100);
$$;

revoke all on function public.find_pending_match_alert_households(integer)
  from public, anon, authenticated;
grant execute on function public.find_pending_match_alert_households(integer)
  to service_role;

create or replace function public.invoke_match_alert_sweeper()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supabase_url text;
  v_service_role_key text;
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

  perform net.http_post(
    url := rtrim(v_supabase_url, '/') || '/functions/v1/dispatch-match-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_role_key
    ),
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

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    if exists (select 1 from cron.job where jobname = 'sweep-match-alerts-every-5m') then
      perform cron.unschedule('sweep-match-alerts-every-5m');
    end if;
    perform cron.schedule(
      'sweep-match-alerts-every-5m',
      '*/5 * * * *',
      'select public.invoke_match_alert_sweeper();'
    );
  end if;
exception
  when others then
    null;
end;
$$;
