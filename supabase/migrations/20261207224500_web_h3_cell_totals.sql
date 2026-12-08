-- Distinct household totals per H3 resolution-7 cell for unfiltered web heatmaps.
-- Prevents double-counting multi-origin households that appear in multiple
-- (h3_index_res7, hometown_district) rows of web_h3_density_view.

create or replace view public.web_h3_cell_totals_view as
select
  h.h3_index_res7,
  count(distinct h.id) as household_count
from public.households h
join public.users u on u.household_id = h.id
where u.status = 'active'
group by h.h3_index_res7
having count(distinct h.id) >= 2;

revoke all on public.web_h3_cell_totals_view from public, anon, authenticated;
grant select on public.web_h3_cell_totals_view to anon, authenticated, service_role;
