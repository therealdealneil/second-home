---
type: "Reference"
title: "Edge Functions and Security Controls"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-eadc4d4e51addc8e23fadafb
    resource: repo://supabase/functions/_shared/attestation.ts
  - id: openwiki-source-16f7c03d2a25c0f47072a500
    resource: repo://supabase/functions/_shared/geo.ts
  - id: openwiki-source-f148adb68cebc7914006c7da
    resource: repo://supabase/functions/_shared/gpsGate.ts
  - id: openwiki-source-f9e1322deb40e5af1065a10f
    resource: repo://supabase/functions/_shared/rateLimit.ts
  - id: openwiki-source-35a755d528c3a8c28e7cdce0
    resource: repo://supabase/functions/_shared/validation.ts
  - id: openwiki-source-6670c9d0f89d101a6896f143
    resource: repo://supabase/functions/activate-account/handler.ts
  - id: openwiki-source-95a834c4981dc41d67788307
    resource: repo://supabase/functions/auth-challenge/handler.ts
  - id: openwiki-source-765d77cf88adfad1dad1701a
    resource: repo://supabase/functions/create-community-pin/handler.ts
  - id: openwiki-source-5012772ae99ddad731d9761d
    resource: repo://supabase/functions/create-household/handler.ts
  - id: openwiki-source-f7bda448dc89988211d58ce3
    resource: repo://supabase/functions/dispatch-match-alerts/handler.ts
  - id: openwiki-source-d697f68ac70f0ab2ac3d9eca
    resource: repo://supabase/functions/web-community-pins/handler.ts
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Edge Functions and Security Controls

Second Home runs 16 Supabase Edge Functions on Deno (`supabase/functions/deno.json`, importing `@supabase/supabase-js@2`, `h3-js@4`, and `zod@4`). Every endpoint splits its pure dependency-injected request handler (`create<Name>Handler(deps)` in `handler.ts`) from the Deno runtime entrypoint (`index.ts`), enabling unit testing without live external services.

## Shared Utilities (`supabase/functions/_shared/`)

- **`attestation.ts`**: Verifies Apple App Attest (CBOR attestation/assertion objects, certificate chain, sign count, and stored SPKI public key in Redis) and Google Play Integrity (service-account JWT exchange and verdict verification), bound to a single-use 60-second nonce and SHA-256 `payloadHash`. Supports `"enforce"` and `"dev_bypass"` modes.
- **`gpsGate.ts`**: Runs `runHouseholdGpsAndAttestationGate`, enforcing:
  1. Verified `phoneE164` on the authenticated Supabase user
  2. Device attestation + 60s nonce + payload hash
  3. 24-hour `pin_lock:<userId>` check in Upstash Redis
  4. Mock GPS rejection (`gps.mocked === true` -> HTTP 403 `mock_gps_detected`)
  5. Greater San Antonio bounding polygon check (`isPointInGreaterSanAntonio` -> HTTP 422 `outside_san_antonio` with `waitlistEligible: true`)
  6. Impossible travel check (`> 600 mph` between `last_gps:<userId>` fixes -> 24h lock)
  7. Coordinate precision anomaly detection -> silent quarantine
- **`geo.ts`**: Haversine distance, bearing/offset math for one-time `0.5–1.5 mi` public coordinate fuzzing (`FUZZ_RADIUS_MIN_MILES` / `FUZZ_RADIUS_MAX_MILES`), San Antonio metro polygon, neighborhood inference (`SAN_ANTONIO_NEIGHBORHOODS`), and distance constants (`HOUSEHOLD_JOIN_MAX_DISTANCE_METERS = 40233`, `VERIFIED_LOCAL_MAX_DISTANCE_METERS = 24140.16`, `HOMETOWN_VISIT_MAX_DISTANCE_METERS = 40233.6`).
- **`validation.ts`**: Zod v4 schemas and rate-limit constants (`AUTH_NONCE_TTL_SECONDS = 60`, `PIN_UPDATE_LOCK_SECONDS = 86400`, `ICEBREAKER_MAX_LENGTH = 140`, `COMMUNITY_PIN_DAILY_LIMIT = 5`, `COMMUNITY_PIN_WINDOW_SECONDS = 86400`, URL/phone filters with `\r\n` normalization, and request payload schemas).
- **`rateLimit.ts` & `redis.ts`**: Upstash Redis sliding-window rate limiting, `X-RateLimit-*` / `Retry-After` headers, and IP extraction (`extractClientIp` and `extractTrustedWebClientIp` using `x-secondhome-proxy-secret` + `x-secondhome-client-ip`).
- **`http.ts`, `env.ts`, `supabase.ts`, `notifications.ts`**: Standardized JSON/error responses, environment loading, `service_role` Supabase adapter, and Expo Push / WhatsApp notification helpers.

## Endpoints

| Function | Purpose | Key Controls |
| :--- | :--- | :--- |
| `auth-challenge` | Issues a single-use 60-second nonce for attestation-protected mutations. | Stored in Upstash Redis (`AUTH_NONCE_TTL_SECONDS = 60`). |
| `create-household` | Creates a household and admin user, fuzzing `public_current_geog` once (0.5–1.5 mi) and computing `h3_index_res7`. | `runHouseholdGpsAndAttestationGate`, atomic `create_household_with_admin` RPC. |
| `join-household` | Joins an existing household via `inviteCode`. | `runHouseholdGpsAndAttestationGate`, 25-mile proximity check. |
| `send-connection-request` | Creates a `pending` connection with an icebreaker greeting. | Device attestation + nonce, icebreaker URL/phone rejection, 24h rate limit (10 new / 25 verified local). |
| `map-query` | Proxies dual-radius spatial discovery (`find_matching_households`). | Authenticated JWT required; 30 req/min rate limit. |
| `web-h3-density` | Serves k-anonymous H3 res-7 density cells (`>= 2` households) for the web preview map. | `extractTrustedWebClientIp`, 10 req/min rate limit. |
| `blurred-preview` | Returns blurred match counts for onboarding/pre-activation (`get_blurred_match_preview`). | 10 req/min rate limit. |
| `gps-heartbeat` | Records `san_antonio_local` (15 mi) or `hometown_visit` (25 mi) GPS heartbeats. | 12 req/hr rate limit; updates verification badges. |
| `send-sms-otp` | Triggers SMS OTP verification. | 3 req/hr per phone and per device. |
| `activate-account` | Activates a verified user account and triggers match alert dispatch if a household is attached. | Authenticated user check. |
| `delete-account` | Deletes the user account via `auth.admin.deleteUser`, triggering household reconciliation. | Authenticated user check. |
| `notify-connection-event` | Sends push notifications on connection events. | Uses `device_push_tokens` and Expo Push API. |
| `dispatch-match-alerts` | Dispatches F-14 WhatsApp and push match alerts in paginated batches or sweep mode (`mode: "sweep"`). | Authorizes `Authorization: Bearer` or `apikey` against `service_role` / secret keys (`constantTimeEqualStrings`); uses `claim_match_alert_dispatch` / `release_match_alert_dispatch` locks and `match_alert_deliveries` idempotency. |
| `waitlist-signup` | Records expansion-metro waitlist signups (`Austin, TX`, `Dallas-Fort Worth, TX`, `Houston, TX`, `Other`). | 5 req/hr rate limit. |
| `create-community-pin` | Creates an F-16 "Taste of Home" community spot in Greater San Antonio. | Device attestation + 60s nonce, `active` account check, Greater San Antonio geofence, 5 req/24h limit (`COMMUNITY_PIN_DAILY_LIMIT`), and `create_community_pin_record` RPC. |
| `web-community-pins` | Serves peer-confirmed F-16 community pins from `web_community_pins_view` for the read-only web preview. | `extractTrustedWebClientIp`, 10 req/min rate limit, optional `category` filter. |
