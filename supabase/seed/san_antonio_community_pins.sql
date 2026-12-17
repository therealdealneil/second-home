-- supabase/seed/san_antonio_community_pins.sql
-- Seed 8 realistic Greater San Antonio "Taste of Home" community pins for local/staging testing.
-- Requires san_antonio_mock_households.sql (mock.user01 / 10000000-0000-4000-8000-000000000001) to be loaded first.

begin;

do $$
declare
  v_seed_user_id uuid := '10000000-0000-4000-8000-000000000001'::uuid;
  v_second_user_id uuid := '10000000-0000-4000-8000-000000000002'::uuid;
begin
  if not exists (select 1 from public.users where id = v_seed_user_id) then
    raise notice 'Seed user % not found; skipping san_antonio_community_pins seed.', v_seed_user_id;
    return;
  end if;

  insert into public.community_pins (
    id,
    created_by,
    name,
    category,
    neighborhood_name,
    address_line,
    notes,
    location_geog,
    status
  )
  values
    (
      '20000000-0000-4000-8000-000000000001'::uuid,
      v_seed_user_id,
      'Wurzbach Indian Grocery & Farsan',
      'grocery',
      'Medical Center',
      '8420 Wurzbach Rd, San Antonio, TX',
      'Fresh methi, valor, frozen undhiyu, and weekend khaman-dhokla trays near Medical Center.',
      extensions.st_setsrid(extensions.st_makepoint(-98.5731, 29.5142), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000002'::uuid,
      v_seed_user_id,
      'BAPS Shri Swaminarayan Mandir San Antonio',
      'temple',
      'Northeast Corridor',
      '12800 Nacogdoches Rd, San Antonio, TX',
      'Warm Gujarati community gathering, weekly sabha, and festive Annakut celebrations.',
      extensions.st_setsrid(extensions.st_makepoint(-98.4048, 29.5582), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000003'::uuid,
      v_seed_user_id,
      'Hindu Temple of San Antonio',
      'temple',
      'Helotes / NW Corridor',
      '18511 Bandera Rd, Helotes, TX',
      'Peaceful mandir in the northwest hills with Navratri aarti and weekend cultural classes.',
      extensions.st_setsrid(extensions.st_makepoint(-98.6865, 29.5754), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000004'::uuid,
      v_seed_user_id,
      'Stone Oak Navratri Garba Pavilion',
      'garba_venue',
      'Stone Oak',
      '19200 Stone Oak Pkwy, San Antonio, TX',
      'Family-friendly Navratri dandiya nights with live dhol and plenty of parking.',
      extensions.st_setsrid(extensions.st_makepoint(-98.4841, 29.6228), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000005'::uuid,
      v_seed_user_id,
      'Saffron & Masala Chai House',
      'restaurant_sweets',
      'Medical Center',
      '7210 Louis Pasteur Dr, San Antonio, TX',
      'Authentic masala chai, fafda-jalebi on Sunday mornings, and Jain-friendly thalis.',
      extensions.st_setsrid(extensions.st_makepoint(-98.5674, 29.5038), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000006'::uuid,
      v_seed_user_id,
      'Medical Center Family Physicians (Gujarati-Speaking)',
      'doctor_clinic',
      'Medical Center',
      '7940 Floyd Curl Dr, San Antonio, TX',
      'Bilingual Gujarati/English primary care clinic very helpful for visiting parents and seniors.',
      extensions.st_setsrid(extensions.st_makepoint(-98.5782, 29.5105), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000007'::uuid,
      v_seed_user_id,
      'Gujarati Samaj of San Antonio Hub',
      'cultural_org',
      'Alamo Ranch',
      '11200 Alamo Ranch Pkwy, San Antonio, TX',
      'Coordinates Diwali dinner, summer picnics, and newcomer welcome meetups across the city.',
      extensions.st_setsrid(extensions.st_makepoint(-98.7165, 29.4864), 4326)::extensions.geography,
      'active'
    ),
    (
      '20000000-0000-4000-8000-000000000008'::uuid,
      v_seed_user_id,
      'Leon Valley Spice & Mithai Bazaar',
      'grocery',
      'Leon Valley',
      '6400 Bandera Rd, Leon Valley, TX',
      'Great spot for fresh surti papdi, Kesar mango boxes in season, and puja samagri.',
      extensions.st_setsrid(extensions.st_makepoint(-98.6134, 29.4946), 4326)::extensions.geography,
      'active'
    )
  on conflict (id) do nothing;

  insert into public.community_pin_endorsements (pin_id, user_id)
  values
    ('20000000-0000-4000-8000-000000000001'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000002'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000003'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000004'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000005'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000006'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000007'::uuid, v_seed_user_id),
    ('20000000-0000-4000-8000-000000000008'::uuid, v_seed_user_id)
  on conflict (pin_id, user_id) do nothing;

  if exists (select 1 from public.users where id = v_second_user_id) then
    insert into public.community_pin_endorsements (pin_id, user_id)
    values
      ('20000000-0000-4000-8000-000000000001'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000002'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000003'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000004'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000005'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000006'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000007'::uuid, v_second_user_id),
      ('20000000-0000-4000-8000-000000000008'::uuid, v_second_user_id)
    on conflict (pin_id, user_id) do nothing;
  end if;
end
$$;

commit;
