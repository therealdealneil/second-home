-- 20261217010000_f16_web_view_peer_confirmation.sql
-- Require peer confirmation (>= 2 neighbor endorsements) before a community spot
-- is surfaced on the unauthenticated public web preview view.

create or replace view public.web_community_pins_view as
select
  p.id,
  p.name,
  p.category,
  p.neighborhood_name,
  p.address_line,
  p.notes,
  extensions.st_y(p.location_geog::extensions.geometry) as lat,
  extensions.st_x(p.location_geog::extensions.geometry) as lng,
  p.endorsement_count,
  p.created_at
from public.community_pins p
where p.status = 'active'
  and p.endorsement_count >= 2;

revoke all on public.web_community_pins_view from public, anon, authenticated;
grant select on public.web_community_pins_view to service_role;
