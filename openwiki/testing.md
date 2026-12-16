---
type: "Reference"
title: "Testing and Verification"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-16T01:57:14.012Z
sources:
  - id: openwiki-source-aa053b148326d47e0a676860
    resource: repo://apps/web/src/lib/rlsGuardrails.test.ts
  - id: openwiki-source-6fe10cfb5ec054ca681eb262
    resource: repo://apps/web/vitest.config.ts
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-692a67b888d1f42cb46761e1
    resource: repo://packages/shared/vitest.config.ts
  - id: openwiki-source-26bc4b0eceeac6c905936caa
    resource: repo://supabase/functions/edgeHandlers.test.ts
generated: { by: "antigravity", at: "2026-12-16T01:57:14.012Z" }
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
  - `discovery.test.ts`: Icebreaker URL/phone blocking, presets, WhatsApp URLs, waitlist validation, and match evaluation.
  - `edgeSecurity.test.ts`: Schema validation, impossible travel, precision anomalies, radius clamping, and attestation payload canonicalization.
  - `enums.test.ts`: Enum synchronization, account status permissions, and E.164 phone normalization.
  - `h3.test.ts`: H3 res-7 indexing, hex polygons, and k-anonymity filtering.
  - `liveApi.test.ts`, `locations.test.ts`, `navigation.test.ts`, `notifications.test.ts`, `spatial.test.ts`: API schemas, Gujarat gazetteer search, navigation constants, notification routing, polygon checks, static fuzzing, and Gujarat pin projection.
- **Edge Function handler suite** (`supabase/functions/edgeHandlers.test.ts`):
  - Exercises all 14 Edge Function `handler.ts` factories (`createAuthChallengeHandler`, `createCreateHouseholdHandler`, `createJoinHouseholdHandler`, `createSendConnectionRequestHandler`, `createMapQueryHandler`, `createWebH3DensityHandler`, `createBlurredPreviewHandler`, `createGpsHeartbeatHandler`, `createSendSmsOtpHandler`, `createDeleteAccountHandler`, `createNotifyConnectionEventHandler`, `createDispatchMatchAlertsHandler`, `createWaitlistSignupHandler`) using an in-memory Redis mock and mock `EdgeDbAdapter`.

### `@second-home/web` (`apps/web/vitest.config.ts`)

Runs in Vitest (`environment: "node"`, `@` alias mapped to `apps/web/src`):

- `apps/web/src/lib/rlsGuardrails.test.ts`: Static SQL migration audit verifying that every `CREATE TABLE` in `supabase/migrations/*.sql` enables RLS in the same migration and never grants `anon`, `authenticated`, or `public` access to `exact_current_geog`, `phone_e164`, or `invite_code`.
- `apps/web/src/lib/h3Density.test.ts`: Verifies H3 density aggregation and k-anonymity suppression.
- `apps/web/src/lib/explorerHelpers.test.ts`, `mobileHandoff.test.ts`, `wellKnown.test.ts`: Tests web explorer helpers, QR/mobile handoff URLs, and Universal Links / App Links payloads.

### `@second-home/mobile`

- `apps/mobile/plugins/withWindowsCmakeVersion.test.js`: Tests the custom Expo Windows CMake config plugin.
