---
type: "Reference"
title: "Testing and Verification"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-72d51685390971dfb7535ab7
    resource: repo://apps/web/src/lib/communityPins.test.ts
  - id: openwiki-source-d792d2f8df5dc67ff3cfab6d
    resource: repo://apps/web/src/lib/legalAndSeo.test.ts
  - id: openwiki-source-aa053b148326d47e0a676860
    resource: repo://apps/web/src/lib/rlsGuardrails.test.ts
  - id: openwiki-source-87f81800f0e7d7d373498414
    resource: repo://apps/web/src/lib/waitlist.test.ts
  - id: openwiki-source-6fe10cfb5ec054ca681eb262
    resource: repo://apps/web/vitest.config.ts
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-42ce038fb6f0687d52a92a16
    resource: repo://packages/shared/src/communityPins.test.ts
  - id: openwiki-source-9536b6bb451d486f5efa20e7
    resource: repo://packages/shared/src/hometownCard.test.ts
  - id: openwiki-source-692a67b888d1f42cb46761e1
    resource: repo://packages/shared/vitest.config.ts
  - id: openwiki-source-26bc4b0eceeac6c905936caa
    resource: repo://supabase/functions/edgeHandlers.test.ts
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Testing and Verification

The monorepo uses **Vitest** (`^5.1.1`) orchestrated by Turborepo (`pnpm test`), alongside Node's test runner for the Expo config plugin and `pnpm typecheck`, `pnpm lint`, and `pnpm build` checks.

## Running Verification Commands

Run from the repository root (`package.json`):

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm build          # required for web or shared changes
pnpm format:check   # Prettier formatting check
```

## Test Suites

### `@second-home/shared` & Edge Functions (`packages/shared/vitest.config.ts`)

`packages/shared/vitest.config.ts` runs both `packages/shared/src/**/*.test.ts` and `../../supabase/functions/**/*.test.ts` in Vitest:

- **Shared unit suites** (`packages/shared/src/*.test.ts`):
  - `appFlow.test.ts`: State machine transitions and snapshot serialization.
  - `communityPins.test.ts`: F-16 category metadata, notes URL/phone filtering, and community pin schemas.
  - `discovery.test.ts`: Icebreaker URL/phone blocking, presets, WhatsApp URLs, waitlist validation, and match evaluation.
  - `edgeSecurity.test.ts`: Schema validation, impossible travel, precision anomalies, radius clamping, and attestation payload canonicalization.
  - `enums.test.ts`: Enum synchronization, account status permissions, and E.164 phone normalization.
  - `h3.test.ts`: H3 res-7 indexing, hex polygons, and k-anonymity filtering.
  - `hometownCard.test.ts`: F-15 hometown share card formatting, headline generation, and WhatsApp share URLs.
  - `liveApi.test.ts`, `locations.test.ts`, `navigation.test.ts`, `notifications.test.ts`, `spatial.test.ts`: API schemas, Gujarat gazetteer search, navigation constants, notification routing, polygon checks, static fuzzing, and Gujarat pin projection.
- **Edge Function handler suite** (`supabase/functions/edgeHandlers.test.ts`):
  - Exercises Edge Function `handler.ts` factories (including `createCreateCommunityPinHandler`, `createWebCommunityPinsHandler`, `createDispatchMatchAlertsHandler`, and `createActivateAccountHandler`) using an in-memory Redis mock and mock `EdgeDbAdapter`.

### `@second-home/web` (`apps/web/vitest.config.ts`)

Runs in Vitest (`environment: "node"`, `@` alias mapped to `apps/web/src`):

- `apps/web/src/lib/rlsGuardrails.test.ts`: Static SQL migration audit verifying that every `CREATE TABLE` in `supabase/migrations/*.sql` enables RLS in the same migration and never grants `anon`, `authenticated`, or `public` access to `exact_current_geog`, `phone_e164`, or `invite_code`.
- `apps/web/src/lib/h3Density.test.ts`: Verifies H3 density aggregation and k-anonymity suppression.
- `apps/web/src/lib/communityPins.test.ts`, `legalAndSeo.test.ts`, `waitlist.test.ts`: Tests F-16 web community pin loading/filtering, `/privacy` / `/terms` / `sitemap.ts` metadata, and waitlist submission handling.
- `apps/web/src/lib/explorerHelpers.test.ts`, `mobileHandoff.test.ts`, `wellKnown.test.ts`: Tests web explorer helpers, QR/mobile handoff URLs, and Universal Links / App Links payloads.

### `@second-home/mobile`

- `apps/mobile/plugins/withWindowsCmakeVersion.test.js`: Tests the custom Expo Windows CMake config plugin.
