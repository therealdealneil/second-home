---
type: "Reference"
title: "Database Schema, RLS, and Privacy Architecture"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-1238f7c32190b295e5323c81
    resource: repo://supabase/migrations/20261122171805_initial_schema.sql
  - id: openwiki-source-6830bac5577ae48e42d34bca
    resource: repo://supabase/migrations/20261215221500_f14_match_alert_triggers_and_sweeper.sql
  - id: openwiki-source-11a004445de0bc316145274d
    resource: repo://supabase/migrations/20261216000000_f16_community_pins.sql
  - id: openwiki-source-f27c6a4ab09167a222558820
    resource: repo://supabase/migrations/20261217000000_f16_community_pins_review_fixes.sql
  - id: openwiki-source-9d85a330c2b0a7befa6967a3
    resource: repo://supabase/migrations/20261217020000_f16_recheck_active_and_web_view_peers.sql
  - id: openwiki-source-f453d6b71ee05850f5e26f46
    resource: repo://supabase/migrations/20261219221200_f14_sweeper_sb_secret_header.sql
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Database Schema, RLS, and Privacy Architecture

Second Home uses Supabase Postgres (major version 17) with PostGIS and `pgcrypto` installed in the `extensions` schema (`supabase/config.toml`, `supabase/migrations/20261122171805_initial_schema.sql`). The schema enforces location privacy, k-anonymity, and privilege minimization directly at the database layer.

## Extensions and Enums

- **Extensions**: `postgis` and `pgcrypto` are installed in `extensions` rather than `public`.
- **Enums** (kept in sync with `packages/shared/src/enums.ts`):
  - `public.age_bracket_enum`: `'20s'`, `'30s'`, `'40s'`, `'50s'`, `'60_plus'`
  - `public.life_stage_enum`: `'solo_student'`, `'couple'`, `'family_young_kids'`, `'family_teens'`, `'empty_nester_senior'`
  - `public.account_status_enum`: `'quarantined'`, `'active'`, `'paused'`, `'suspended'`
  - `public.connection_status_enum`: `'pending'`, `'accepted'`, `'declined'`, `'blocked'`
  - `public.gujarat_location_type_enum` (added in `20261122173227_gujarat_locations.sql`)
  - `public.community_pin_category_enum`: `'grocery'`, `'temple'`, `'garba_venue'`, `'restaurant_sweets'`, `'doctor_clinic'`, `'cultural_org'` (`20261216000000_f16_community_pins.sql`)
  - `public.community_pin_status_enum`: `'active'`, `'quarantined'`, `'removed'` (`20261216000000_f16_community_pins.sql`)

## Core Tables

| Table | Purpose | Sensitive / Restricted Columns |
| :--- | :--- | :--- |
| `public.households` | One pin per physical home, storing fuzzed `public_current_geog`, `h3_index_res7`, `life_stage`, `is_verified_local`. | `exact_current_geog` (never exposed to clients), `invite_code` (join secret; readable only by household admin via RPC). |
| `public.users` | Household members linked to `auth.users`, storing `hometown_name`, `hometown_district`, `hometown_geog`, `interests` (max 5), `status`, `vouch_count`, `is_hometown_visit_verified`. | `phone_e164` (released only via `get_whatsapp_handoff_link` or `service_role` match alerts), `status`, `vouch_count`, `household_id`. |
| `public.connections` | Directed connection requests (`requester_id`, `recipient_id`, `status`, `icebreaker_text` <= 140 chars, no URLs or phone numbers). | Enforces unordered uniqueness on active/pending/accepted pairs (`connections_unordered_active_pair`). |
| `public.hometown_vouches` | Peer vouching (`voucher_id`, `vouched_user_id`), synced to `users.vouch_count` via `trg_hometown_vouches_sync_count`. | No self-vouching (`voucher_id <> vouched_user_id`). |
| `public.gujarat_locations` | Reference gazetteer for Gujarat districts, towns, and neighborhoods (`20261122173227_gujarat_locations.sql`). | Publicly readable (`SELECT` granted to `anon`, `authenticated`). |
| `public.user_reports` & `public.moderation_review_queue` | Abuse reporting and moderation queue (`20261206220000_step3_3_trust_moderation_and_preview.sql`). | `trg_user_reports_auto_quarantine` auto-quarantines reported users; `moderation_review_queue` is `service_role` only. |
| `public.gps_heartbeats` | Records `san_antonio_local` and `hometown_visit` verification heartbeats. | `service_role` only. |
| `public.waitlist_signups` | Expansion metro waitlist (`Austin, TX`, `Dallas-Fort Worth, TX`, `Houston, TX`, `Other`). | `service_role` only. |
| `public.device_push_tokens` | Client-owned Expo push tokens (`20261209010000_step5_3_push_tokens_and_alerts.sql`), with exclusive token ownership enforced by `register_device_push_token`. | RLS restricts CRUD to `auth.uid() = user_id`. |
| `public.match_alert_deliveries` & `public.match_alert_dispatch_state` | Idempotency log (`attempt_count`, `updated_at`), batch cursor state (`rescan_requested`), and household-level dispatch locking for F-14 alerts (`20261215221500_f14_match_alert_triggers_and_sweeper.sql`). | `service_role` only. |
| `public.community_pins`, `public.community_pin_endorsements`, `public.community_pin_reports` | F-16 "Taste of Home" San Antonio community spots, endorsements, and moderation reports (`20261216000000_f16_community_pins.sql`). | `service_role` only for direct table access; clients use `SECURITY DEFINER` RPCs or Edge Functions. `notes` blocks URLs and phone numbers. |

## Privilege Lockdown and RLS

Supabase grants `ALL` on new `public` tables to `anon` and `authenticated` by default, which renders column-level `REVOKE SELECT` ineffective while a table-level `SELECT` grant exists. Therefore, every migration follows a strict lockdown pattern:

1. **Enable RLS** in the same migration that creates the table.
2. **Revoke all privileges** at the table level from `public`, `anon`, and `authenticated`.
3. **Grant explicit column lists** where client access is intended:
   - `public.households`: `authenticated` has `SELECT` on safe columns only (omitting `exact_current_geog` and `invite_code`), scoped by `"Users can view their own household"` (`20261215042432_step5_2_households_own_select_policy.sql`). Cross-household reads go through `find_matching_households`.
   - `public.users`: `authenticated` has `SELECT` on safe columns (omitting `phone_e164`) and `UPDATE` only on self-editable columns (`first_name`, `avatar_url`, `age_bracket`, `interests`, `whatsapp_alerts_opt_in`). PostgREST `select=*` fails with permission denied; clients must list columns explicitly.
   - Write mutations (`create-household`, `join-household`, `send-connection-request`, `waitlist-signup`, `gps-heartbeat`) execute via Edge Functions using `service_role`.

## Public Views (k-Anonymity)

- **`public.web_h3_density_view`**: Aggregates `h.h3_index_res7` and `u.hometown_district` for `active` users, enforcing `HAVING count(distinct h.id) >= 2`. Granted to `anon` and `authenticated` (runs with owner rights since `anon` has no base-table access).
- **`public.web_h3_cell_totals_view`** (`20261207224500_web_h3_cell_totals.sql`): Aggregates distinct `household_count` per `h3_index_res7` (`>= 2` households) for unfiltered web heatmaps so multi-origin households are not double-counted.
- **`public.web_community_pins_view`** (`20261216000000_f16_community_pins.sql`, tightened in `20261217010000_f16_web_view_peer_confirmation.sql` and `20261217020000_f16_recheck_active_and_web_view_peers.sql`): `service_role`-only view exposing active F-16 community pins (`status = 'active'`, `endorsement_count >= 2`, and at least one endorsement from a distinct household) for the `web-community-pins` Edge Function. Seed data lives in `supabase/seed/san_antonio_community_pins.sql`.

## Key RPCs (`SECURITY DEFINER`)

All `SECURITY DEFINER` functions set `search_path = ''` with fully qualified names and revoke `EXECUTE` from `public` and `anon`:

- `public.find_matching_households(...)`: Dual-radius spatial discovery for `authenticated` users (`quarantined` or `active`), clamping current radius to `40233` m (25 mi), hometown radius to `80467` m (50 mi, or `NULL` for San Antonio-only flip mode), and `LIMIT 100`.
- `public.get_whatsapp_handoff_link(p_connection_id)`: The **only** client-callable path that reads `phone_e164`. Requires `status = 'accepted'`, both users `'active'` or `'paused'`, and percent-encodes the greeting byte-by-byte.
- `public.get_my_household_invite_code()`: Returns `households.invite_code` only to an `'active'` or `'paused'` household admin.
- `public.create_household_with_admin(...)`: Atomic household + admin user creation (`service_role`).
- `public.respond_to_connection_request`, `public.block_user`, `public.set_ghost_mode`, `public.vouch_for_user`, `public.report_user`, `public.get_blurred_match_preview`, `public.register_device_push_token`: Authenticated social, trust, and device-token RPCs.
- `public.list_community_pins`, `public.toggle_community_pin_endorsement`, `public.report_community_pin`: Authenticated F-16 community pin RPCs (`20261216000000_f16_community_pins.sql`).
- `public.create_community_pin_record` (`20261217000000_f16_community_pins_review_fixes.sql`, `20261217020000_f16_recheck_active_and_web_view_peers.sql`): `service_role`-only RPC that rechecks `users.status = 'active'` (`FOR SHARE OF u`), blocks pins within 75 m of the creator's `households.exact_current_geog`, and blocks duplicate pins within 200 m.
- `public.record_gps_heartbeat`, `public.find_whatsapp_match_alert_recipients`, `public.claim_match_alert_dispatch`, `public.release_match_alert_dispatch`, `public.request_match_alert_rescan`, `public.reset_match_alert_dispatch_cursor`, `public.invoke_match_alert_sweeper` (`20261219221200_f14_sweeper_sb_secret_header.sql` supporting `sb_secret_` `apikey` and legacy `Bearer` headers): `service_role`-only operational RPCs.

## Triggers

- `trg_users_reconcile_household_after_delete` (`20261208203500_step5_1_household_delete_reconciliation_trigger.sql`): Atomically deletes orphaned households or promotes the oldest remaining member to `is_household_admin = true` when a `public.users` row is deleted.
- `trg_user_reports_auto_quarantine` & `trg_hometown_vouches_sync_count`: Maintain moderation quarantine state and `users.vouch_count`.
- `trg_match_alert_deliveries_bump_attempt` & `trg_users_quarantine_activate_rescan` (`20261215221500_f14_match_alert_triggers_and_sweeper.sql`): Increment retry attempts on failed match alert deliveries and request a household rescan when a quarantined user becomes `active`.
- `trg_community_pin_endorsements_sync_count` (atomic `+1`/`-1` in `20261217000000_f16_community_pins_review_fixes.sql`) & `trg_auto_quarantine_community_pin`: Maintain `community_pins.endorsement_count` and auto-quarantine pins with `>= 3` Verified Local reports.
