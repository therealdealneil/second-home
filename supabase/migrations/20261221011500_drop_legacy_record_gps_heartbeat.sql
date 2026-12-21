-- Drop legacy 5-arg public.record_gps_heartbeat superseded by public.record_gps_heartbeat_v2
drop function if exists public.record_gps_heartbeat(
  uuid,
  uuid,
  text,
  double precision,
  timestamptz
);
