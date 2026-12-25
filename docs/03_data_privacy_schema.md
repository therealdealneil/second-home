# 03 — Data & Privacy Schema (PostgreSQL + PostGIS)

## 1. Core Privacy & Security Guarantees
1. **Zero Raw Coordinate Exposure:** `exact_current_geog` is stored on the `households` table and locked via Postgres Row-Level Security (RLS). Client JWTs never have `SELECT` access to this column.
2. **Single-Pin Household Fuzzing:** All members of a household share one `public_current_geog` (computed once at household creation via a random 0.5–1.5 mile offset) so overlapping family pins cannot be used to triangulate a home address.
3. **Dual-Origin Spatial Joins:** Every `users` record stores its own `hometown_geog`, allowing a single household pin to match neighbors from *either* spouse's hometown.
4. **K-Anonymity Web Aggregation:** Public web heatmaps aggregate counts into Uber H3 hexagons and suppress cells with fewer than 2 households so isolated homes are never pinpointed.

---

## 2. Database Schema (Supabase / PostgreSQL 17 + PostGIS)

```sql
-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Enum types for low-friction filtering
CREATE TYPE age_bracket_enum AS ENUM ('20s', '30s', '40s', '50s', '60_plus');
CREATE TYPE life_stage_enum AS ENUM (
  'solo_student',
  'couple',
  'family_young_kids',
  'family_teens',
  'empty_nester_senior'
);
CREATE TYPE account_status_enum AS ENUM ('quarantined', 'active', 'paused', 'suspended');
CREATE TYPE connection_status_enum AS ENUM ('pending', 'accepted', 'declined', 'blocked');
CREATE TYPE connection_relationship_enum AS ENUM ('neighbor_intro', 'known_friend');

-- 1. HOUSEHOLDS: Anchors the San Antonio location (1 pin per physical home)
CREATE TABLE households (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_label TEXT, -- Optional, e.g., "Patel Family"
  life_stage life_stage_enum,
  -- SENSITIVE: Exact GPS coordinate (never exposed to client queries)
  exact_current_geog GEOGRAPHY(Point, 4326) NOT NULL,
  -- PUBLIC: Pre-fuzzed coordinate (0.5 - 1.5 mi random offset) for mobile map pins
  public_current_geog GEOGRAPHY(Point, 4326) NOT NULL,
  -- PUBLIC AGGREGATION: Uber H3 resolution-7 hex index for read-only web heatmaps
  h3_index_res7 TEXT NOT NULL,
  neighborhood_name TEXT, -- e.g., "Stone Oak", "Medical Center"
  invite_code TEXT UNIQUE DEFAULT encode(gen_random_bytes(6), 'hex'),
  is_verified_local BOOLEAN DEFAULT FALSE, -- True after 7+ days consistent GPS presence
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_households_public_geog ON households USING GIST (public_current_geog);
CREATE INDEX idx_households_h3 ON households (h3_index_res7);

-- 2. USERS / HOUSEHOLD MEMBERS: Individual profiles & Gujarat hometown origins
CREATE TABLE users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  is_household_admin BOOLEAN DEFAULT TRUE,
  first_name TEXT NOT NULL,
  avatar_url TEXT,
  phone_e164 TEXT UNIQUE NOT NULL, -- Verified via OTP; shared only on accepted connection
  age_bracket age_bracket_enum,
  -- Gujarat Hometown / Origin Data
  hometown_name TEXT NOT NULL, -- e.g., "Alkapuri, Vadodara, Gujarat"
  hometown_district TEXT NOT NULL, -- e.g., "Vadodara"
  hometown_geog GEOGRAPHY(Point, 4326) NOT NULL,
  interests TEXT[] DEFAULT '{}', -- Max 5 pills
  status account_status_enum DEFAULT 'quarantined',
  vouch_count INT DEFAULT 0,
  whatsapp_alerts_opt_in BOOLEAN DEFAULT FALSE,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_users_hometown_geog ON users USING GIST (hometown_geog);
CREATE INDEX idx_users_household_id ON users (household_id);
CREATE INDEX idx_users_status_age ON users (status, age_bracket);

-- 3. CONNECTIONS: Member-to-member introductions, known-friend confirmations & WhatsApp unlock state
CREATE TABLE connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  icebreaker_text TEXT, -- Required for neighbor_intro; optional for known_friend (URLs/phones blocked when non-null)
  relationship_type connection_relationship_enum NOT NULL DEFAULT 'neighbor_intro',
  status connection_status_enum DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  responded_at TIMESTAMPTZ,
  UNIQUE (requester_id, recipient_id)
);

CREATE INDEX idx_connections_requester ON connections (requester_id, status);
CREATE INDEX idx_connections_recipient ON connections (recipient_id, status);

-- 4. HOMETOWN VOUCHES: Peer-to-peer authenticity verification
CREATE TABLE hometown_vouches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vouched_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (voucher_id, vouched_user_id),
  CHECK (voucher_id <> vouched_user_id)
);

-- 5. USER REPORTS: Abuse moderation & auto-quarantine tracking
CREATE TABLE user_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason_code TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (reporter_id, reported_user_id)
);
```

---

## 3. Core Dual-Radius Spatial Query (RPC Function)
This Postgres function powers the mobile map, returning **grouped household pins** where *any* member of the household matches the searcher's Gujarat radius and optional age/life-stage filters:

```sql
CREATE OR REPLACE FUNCTION find_matching_households(
  p_current_lng DOUBLE PRECISION,
  p_current_lat DOUBLE PRECISION,
  p_current_radius_meters DOUBLE PRECISION, -- e.g., 16093 for 10 miles
  p_hometown_lng DOUBLE PRECISION,
  p_hometown_lat DOUBLE PRECISION,
  p_hometown_radius_meters DOUBLE PRECISION, -- e.g., 24140 for 15 miles
  p_age_brackets age_bracket_enum[] DEFAULT NULL,
  p_life_stages life_stage_enum[] DEFAULT NULL
)
RETURNS TABLE (
  household_id UUID,
  display_label TEXT,
  life_stage life_stage_enum,
  neighborhood_name TEXT,
  is_verified_local BOOLEAN,
  public_lng DOUBLE PRECISION,
  public_lat DOUBLE PRECISION,
  distance_meters DOUBLE PRECISION,
  members JSONB
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH origin_point AS (
    SELECT CASE
      WHEN p_hometown_lng IS NOT NULL AND p_hometown_lat IS NOT NULL
        THEN ST_SetSRID(ST_MakePoint(p_hometown_lng, p_hometown_lat), 4326)::geography
      ELSE NULL
    END AS geog
  ),
  dest_point AS (
    SELECT ST_SetSRID(ST_MakePoint(p_current_lng, p_current_lat), 4326)::geography AS geog
  )
  SELECT
    h.id AS household_id,
    h.display_label,
    h.life_stage,
    h.neighborhood_name,
    h.is_verified_local,
    ST_X(h.public_current_geog::geometry) AS public_lng,
    ST_Y(h.public_current_geog::geometry) AS public_lat,
    ST_Distance(h.public_current_geog, d.geog) AS distance_meters,
    JSONB_AGG(
      JSONB_BUILD_OBJECT(
        'user_id', u.id,
        'first_name', u.first_name,
        'avatar_url', u.avatar_url,
        'age_bracket', u.age_bracket,
        'hometown_name', u.hometown_name,
        'hometown_district', u.hometown_district,
        'hometown_lat', ST_Y(u.hometown_geog::geometry),
        'hometown_lng', ST_X(u.hometown_geog::geometry),
        'vouch_count', u.vouch_count,
        'interests', u.interests
      )
      ORDER BY u.is_household_admin DESC, u.created_at ASC, u.id ASC
    ) AS members
  FROM households h
  JOIN users u ON u.household_id = h.id
  CROSS JOIN dest_point d
  CROSS JOIN origin_point o
  WHERE
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM users me
      WHERE me.id = auth.uid() AND me.status IN ('quarantined', 'active', 'paused')
    )
    AND NOT EXISTS (
      SELECT 1 FROM users me_hh
      WHERE me_hh.id = auth.uid() AND me_hh.household_id = h.id
    )
    AND u.status = 'active'
    AND ST_DWithin(h.public_current_geog, d.geog, LEAST(GREATEST(COALESCE(p_current_radius_meters, 0), 0), 40233))
    AND (p_life_stages IS NULL OR CARDINALITY(p_life_stages) = 0 OR h.life_stage = ANY(p_life_stages))
    AND EXISTS (
      SELECT 1 FROM users match_u
      WHERE match_u.household_id = h.id
        AND match_u.status = 'active'
        AND (
          p_hometown_radius_meters IS NULL
          OR (
            o.geog IS NOT NULL
            AND ST_DWithin(match_u.hometown_geog, o.geog, LEAST(GREATEST(p_hometown_radius_meters, 0), 80467))
          )
        )
        AND (p_age_brackets IS NULL OR CARDINALITY(p_age_brackets) = 0 OR match_u.age_bracket = ANY(p_age_brackets))
    )
    AND NOT EXISTS (
      SELECT 1
      FROM connections c
      JOIN users blocked_u ON blocked_u.household_id = h.id
      WHERE c.status = 'blocked'
        AND (
          (c.requester_id = auth.uid() AND c.recipient_id = blocked_u.id)
          OR (c.recipient_id = auth.uid() AND c.requester_id = blocked_u.id)
        )
    )
  GROUP BY h.id, d.geog
  ORDER BY distance_meters ASC
  LIMIT 100;
$$;
```

---

## 4. Row-Level Security (RLS) & Phone Number Protection

```sql
-- Enable RLS on all core tables
ALTER TABLE households ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE hometown_vouches ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_reports ENABLE ROW LEVEL SECURITY;

-- 1 & 2. Column locks on exact GPS, invite code and phone numbers.
-- NOTE: `REVOKE SELECT (col)` alone is ineffective on Supabase, where anon/authenticated
-- hold table-level SELECT by default. Revoke at table level, then grant an explicit column
-- list (new columns stay private until added). See supabase/migrations/0001_initial_schema.sql.
REVOKE ALL ON households FROM anon, authenticated;
GRANT SELECT (id, display_label, life_stage, public_current_geog, h3_index_res7,
  neighborhood_name, is_verified_local, created_at, updated_at) ON households TO authenticated;
-- users: grant every column EXCEPT phone_e164 (phone is released only via get_whatsapp_handoff_link)

-- 3. Authenticated users can read active user profiles (excluding revoked columns)
CREATE POLICY "Active users are viewable by authenticated users"
  ON users FOR SELECT
  TO authenticated
  USING (status = 'active' OR auth.uid() = id);

-- 4. Users can only update their own profile
CREATE POLICY "Users can update own profile"
  ON users FOR UPDATE
  TO authenticated
  USING (auth.uid() = id);

-- 5. Connections are visible only to the requester or recipient
CREATE POLICY "Participants can view their connections"
  ON connections FOR SELECT
  TO authenticated
  USING (auth.uid() = requester_id OR auth.uid() = recipient_id);

-- 6. Public Web H3 Density View (K-Anonymity >= 2 households per hex)
CREATE OR REPLACE VIEW web_h3_density_view AS
SELECT
  h.h3_index_res7,
  u.hometown_district,
  COUNT(DISTINCT h.id) AS household_count
FROM households h
JOIN users u ON u.household_id = h.id
WHERE u.status = 'active'
GROUP BY h.h3_index_res7, u.hometown_district
HAVING COUNT(DISTINCT h.id) >= 2;

GRANT SELECT ON web_h3_density_view TO anon, authenticated;
```

### Dedicated WhatsApp Handoff RPC (`get_whatsapp_handoff_link`)
Phone numbers (`phone_e164`) are never exposed in general queries. A user can only retrieve a neighbor's WhatsApp link after mutual connection acceptance:

```sql
CREATE OR REPLACE FUNCTION get_whatsapp_handoff_link(p_connection_id UUID)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
  v_other_phone TEXT;
  v_other_name TEXT;
  v_hometown TEXT;
BEGIN
  SELECT
    CASE WHEN c.requester_id = auth.uid() THEN u_rec.phone_e164 ELSE u_req.phone_e164 END,
    CASE WHEN c.requester_id = auth.uid() THEN u_rec.first_name ELSE u_req.first_name END,
    u_req.hometown_district
  INTO v_other_phone, v_other_name, v_hometown
  FROM connections c
  JOIN users u_req ON u_req.id = c.requester_id
  JOIN users u_rec ON u_rec.id = c.recipient_id
  WHERE c.id = p_connection_id
    AND c.status = 'accepted'
    AND (c.requester_id = auth.uid() OR c.recipient_id = auth.uid());

  IF v_other_phone IS NULL THEN
    RAISE EXCEPTION 'Connection not found or not mutually accepted';
  END IF;

  RETURN 'https://wa.me/' || LTRIM(v_other_phone, '+') ||
         '?text=' || REPLACE('Kem cho ' || v_other_name || '! Connected via our ' || v_hometown || ' neighborhood map in San Antonio.', ' ', '%20');
END;
$$;
```

*(Note: See `supabase/migrations/20261225020000_connections_hub_and_known_friends.sql` for the production version, which uses UTF-8 byte percent-encoding, tailors the greeting for `relationship_type = 'known_friend'`, and enforces household-to-household block exclusion.)*

### Connections Hub & Known-Friends RPCs (`authenticated` only, `SECURITY DEFINER`, `search_path = ''`)
- **`list_my_connections()`:** Returns safe connection and counterpart/household metadata (including `interests`, `bio`, `years_in_metro`, `profession_field`, and `alma_mater`) for `pending`, `accepted`, and `declined` rows where the counterpart is `active` or `paused` (excluding household-to-household blocks; max 500 rows ordered by `accepted`, then `pending`, then `declined`). Never returns `phone_e164`, `exact_current_geog`, or `invite_code`. Suppresses `counterpart_public_lat` / `counterpart_public_lng` to `NULL` when `counterpart_is_paused = TRUE` (Ghost Mode), and masks `avatar_url`, `bio`, and `alma_mater` to `NULL` for `quarantined` callers.
- **`list_my_connected_households(p_current_lng, p_current_lat)`:** Powers the *My Circle* map view and Household Drawer fallback for households with `pending` or `accepted` connections outside current discovery filters or in Ghost Mode (excluding household-to-household blocks; max 100 rows ordered with active pins first, coordinates bounds-checked). Populates `public_lat`, `public_lng`, and `distance_meters` only when `has_active_pin = TRUE` (at least one visible active member); otherwise returns `NULL`. Includes member `bio`, `years_in_metro`, `profession_field`, and `alma_mater`, masking `avatar_url`, `bio`, and `alma_mater` to `NULL` for `quarantined` callers. Never returns `phone_e164`, `exact_current_geog`, or `invite_code`.
- **`withdraw_connection_request(p_connection_id)`:** Lets the requester delete their own `pending` outgoing connection row after acquiring the household-pair advisory lock (matching `respond_to_connection_request` and `block_user` lock ordering).

### Profile Enrichment & Avatars Storage (`supabase/migrations/20261225193257_profile_enrichment_and_avatars.sql`)
- **Enums & columns on `public.users`:** `years_in_metro_enum` (`'under_1_year'`, `'1_to_3_years'`, `'3_to_10_years'`, `'10_plus_years'`), `profession_field_enum` (`'tech_engineering'`, `'healthcare'`, `'business_finance'`, `'education'`, `'student'`, `'homemaker_family'`, `'retired'`, `'other'`), `bio` (≤ 160 chars), `alma_mater` (≤ 60 chars). Anti-URL/phone `CHECK` constraints protect `bio`, `alma_mater`, `first_name`, and `households.display_label`; `avatar_url` enforces `https://` ≤ 512 chars.
- **Privilege lockdown:** Explicit column `GRANT SELECT (bio, years_in_metro, profession_field, alma_mater) ON public.users TO authenticated;`, and `REVOKE UPDATE (first_name, avatar_url, age_bracket, interests) ON public.users FROM authenticated;` (keeping `whatsapp_alerts_opt_in` updatable). Direct `public.users` SELECT RLS is restricted to own profile only (`"Users can view own profile"`, `USING ((select auth.uid()) = id)`), replacing the legacy `"Active users are viewable by authenticated users"` policy so cross-user reads always go through `SECURITY DEFINER` RPCs enforcing quarantined-caller masking and block checks.
- **`update_my_profile(...)`:** Atomic `SECURITY DEFINER` RPC requiring `active`/`paused` status, validating/trimming profile fields (strict lowercase `https://` avatar URL, multiline/NBSP/ISO-date-safe anti-phone filter) and deduplicated interests (≤ 5), and allowing `households.display_label` / `life_stage` edits strictly when `is_household_admin = TRUE`.
- **`avatars` Storage bucket & RLS:** Public CDN reads, `2 MiB` max, `image/jpeg` / `image/png` / `image/webp` only (no SVG/HTML). Single-folder owner policies on `storage.objects` (`(storage.foldername(name))[1] = (select auth.uid())::text`); `INSERT`/`UPDATE` require `active`/`paused` status; `delete-account` cleans up `avatars/<userId>/*` best-effort.