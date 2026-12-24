---
type: "Reference"
title: "Shared Package (`@second-home/shared`)"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-289a222a21b6f39c300124d6
    resource: repo://packages/shared/src/appFlow.ts
  - id: openwiki-source-c67e0e23735b6c26724e3069
    resource: repo://packages/shared/src/communityPins.ts
  - id: openwiki-source-68d566da566d85b7c31c990f
    resource: repo://packages/shared/src/discovery.ts
  - id: openwiki-source-763b82f458abadaf6dd9b695
    resource: repo://packages/shared/src/edgeSecurity.ts
  - id: openwiki-source-06be6484bbb8704bac2bdfac
    resource: repo://packages/shared/src/enums.ts
  - id: openwiki-source-ce65e49eb56385f372c0e6e9
    resource: repo://packages/shared/src/hometownCard.ts
  - id: openwiki-source-265221f77947a8a08e9a018a
    resource: repo://packages/shared/src/index.ts
  - id: openwiki-source-8af6e5705cb42d9783274704
    resource: repo://packages/shared/src/spatial.ts
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Shared Package (`@second-home/shared`)

`@second-home/shared` (`packages/shared/package.json`) is a platform-agnostic TypeScript package using `h3-js` (`^4.5.0`) and `zod` (`^4.0.0`). It exports TypeScript source directly from `packages/shared/src/index.ts` with no build step—Next.js consumes it via `transpilePackages` and Metro compiles it natively.

## Exported Modules (`packages/shared/src/index.ts`)

| Module | Responsibilities |
| :--- | :--- |
| `enums.ts` | Mirrors Postgres enums (`AGE_BRACKETS`, `LIFE_STAGES`, `ACCOUNT_STATUSES`, `CONNECTION_STATUSES`, `COMMUNITY_PIN_CATEGORIES`, `COMMUNITY_PIN_STATUSES`, `COMMUNITY_PIN_REPORT_REASONS`), privacy constants (`H3_RESOLUTION = 7`, `MIN_HOUSEHOLDS_PER_HEX = 2`, `MAX_CURRENT_RADIUS_METERS = 40233`, `MAX_HOMETOWN_RADIUS_METERS = 80467`, `ICEBREAKER_MAX_LENGTH = 140`), `isPermittedAccountStatus`, and `normalizePhoneE164`. |
| `spatial.ts` | Greater San Antonio polygon (`SAN_ANTONIO_METRO_POLYGON`), neighborhood lookup (`SAN_ANTONIO_NEIGHBORHOODS`, `inferSanAntonioNeighborhood`), haversine/bearing/offset math, `computeStaticFuzzedPoint` (0.5–1.5 mi static offset), `clampLocalAdjustment`, `validateCapturedGpsFix`, `evaluateBlurredPreviewMatches` (F-12 Dynamic Zoom Fallback), and `projectGujaratDiscoveryPins` (Flip to Gujarat). |
| `h3.ts` | `h3-js` resolution-7 wrappers for converting coordinates to hex indexes, building GeoJSON hex polygons, and filtering cells to meet k-anonymity (`>= 2` households). |
| `locations.ts` | Loads and searches `packages/shared/src/data/gujarat-locations.json` (33 Gujarat districts, towns, and urban neighborhoods). |
| `discovery.ts` | Display labels (`AGE_BRACKET_LABELS`, `LIFE_STAGE_LABELS`), `REPORT_REASON_OPTIONS`, `IcebreakerSchema` / `hasBlockedPhoneNumber` / `ICEBREAKER_URL_REGEX`, `buildIcebreakerPresets`, `buildWhatsappHandoffUrl`, `buildHouseholdInviteWhatsappUrl`, `evaluateDiscoveryMatches`, and `WaitlistSubmissionSchema`. |
| `edgeSecurity.ts` | Request/response Zod schemas for Edge Functions (`CreateHouseholdRequestSchema`, `JoinHouseholdRequestSchema`, `SendConnectionRequestSchema`, `MapQueryRequestSchema`, `WebH3DensityQuerySchema`, `GpsHeartbeatRequestSchema`, `WaitlistSignupRequestSchema`), `canonicalizeAttestationPayload`, `evaluateImpossibleTravel`, `detectCoordinatePrecisionAnomaly`, `clampMapQueryRadii`, and `isEligibleForVouch`. |
| `appFlow.ts` | Pure state machine (`INITIAL_APP_FLOW_STATE`, `appFlowReducer`, `serializeFlowSnapshot`, `parsePersistedFlowSnapshot`) driving onboarding, map mode, and auth intent. |
| `navigation.ts` | Map region types, zoom thresholds (`DYNAMIC_ZOOM_MIN_MATCHES`), fuzz radius bounds (`FUZZ_RADIUS_MIN_MILES`, `FUZZ_RADIUS_MAX_MILES`), and `SAN_ANTONIO_DEFAULT_CENTER`. |
| `notifications.ts` | Push notification payload schemas and deep-link route mapping. |
| `communityPins.ts` | F-16 "Taste of Home" community pin metadata (`COMMUNITY_PIN_CATEGORY_META`, `COMMUNITY_PIN_REPORT_REASON_OPTIONS`), `COMMUNITY_PIN_DAILY_LIMIT = 5`, `CommunityPinNotesSchema` (URL/phone filtering), and create/list/web pin schemas. |
| `hometownCard.ts` | F-15 shareable hometown card model builder (`HometownCardInputSchema`, `HometownCardModel`, `HOMETOWN_CARD_FORMATS`), generating WhatsApp/social share text and origin deep-link URLs. |
| `liveApi.ts` | Zod schemas and types for live RPC/Edge Function responses (`find_matching_households`, connections, blurred preview, community pins). |
