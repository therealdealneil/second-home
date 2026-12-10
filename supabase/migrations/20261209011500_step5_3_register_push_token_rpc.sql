-- 20261209011500_step5_3_register_push_token_rpc.sql
-- Reassign an Expo push token cleanly when a different user signs in on the same
-- physical device by removing stale rows for that token before upserting.

create or replace function public.register_device_push_token(
  p_expo_push_token text,
  p_platform text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_platform not in ('ios', 'android') then
    raise exception 'Invalid push platform.' using errcode = '22023';
  end if;

  if p_expo_push_token is null or length(trim(p_expo_push_token)) = 0 then
    raise exception 'Invalid Expo push token.' using errcode = '22023';
  end if;

  delete from public.device_push_tokens
  where expo_push_token = p_expo_push_token
    and user_id <> v_user_id;

  insert into public.device_push_tokens (user_id, expo_push_token, platform, updated_at)
  values (v_user_id, p_expo_push_token, p_platform, now())
  on conflict (user_id, expo_push_token)
  do update set
    platform = excluded.platform,
    updated_at = now();
end;
$$;

revoke all on function public.register_device_push_token(text, text) from public, anon;
grant execute on function public.register_device_push_token(text, text) to authenticated;
