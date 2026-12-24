-- Drop legacy 5-arg public.record_gps_heartbeat superseded by public.record_gps_heartbeat_v2.
-- Safe to drop: the 5-arg overload is service_role-only (never callable by mobile/web clients)
-- and all backend callers use public.record_gps_heartbeat_v2 (supabase/functions/_shared/supabase.ts).
drop function if exists public.record_gps_heartbeat(
  uuid,
  uuid,
  text,
  double precision,
  timestamptz
);
