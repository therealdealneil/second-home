# Second Home

**Second Home** is a dual-location community discovery app for the **Gujarat, India → Greater San Antonio, TX** corridor. It connects diaspora families who are simultaneously neighbors in San Antonio and former neighbors in Gujarat.

## Overview

Second Home uses a **split-funnel architecture** designed around privacy, anti-abuse, and zero-inbox messaging:

- **Web (`apps/web`)**: Read-only Next.js App Router preview displaying aggregated Uber H3 resolution-7 hexagonal density heatmaps (`>= 2` households per cell) and handing visitors off to the mobile app via QR code. Account registration and pin creation are disabled on web.
- **Mobile (`apps/mobile`)**: Expo (React Native + Expo Router) app where users register, verify their neighborhood via hardware GPS, select their Gujarat hometown, preview blurred local matches, and create or join a household pin.
- **Shared (`packages/shared`)**: Platform-agnostic TypeScript package (`@second-home/shared`) containing shared enums, Zod validation schemas, constants, and H3/spatial helpers.
- **Backend (`supabase/`)**: Supabase (PostgreSQL 17 + PostGIS + Auth) with timestamped SQL migrations (`supabase/migrations/`) and Deno Edge Functions (`supabase/functions/`).

### Key Architecture & Privacy Guardrails

- **Household Grouping**: Family members at the same residence share a single household pin while indexing all members' Gujarat origins.
- **Location & Contact Privacy**: `households.exact_current_geog` and `users.phone_e164` are locked down with PostgreSQL Row-Level Security (RLS) and explicit column grants, and are never exposed to clients. `public_current_geog` is computed once at household creation using a static 0.5–1.5 mi offset.
- **Device Attestation & Rate Limiting**: Write mutations (`create-household`, `join-household`, `send-connection-request`) go through Supabase Edge Functions that verify Apple App Attest / Google Play Integrity alongside a single-use 60-second nonce backed by Upstash Redis.
- **WhatsApp Handoff**: There is no in-app chat. Mutually accepted connections unlock a `wa.me` deep link via `get_whatsapp_handoff_link`.

### Repository Layout

```text
.
├── apps/
│   ├── mobile/          # Expo + React Native + Expo Router (@second-home/mobile)
│   └── web/             # Next.js App Router + Tailwind CSS (@second-home/web)
├── packages/
│   └── shared/          # Shared TypeScript schemas, enums, and helpers (@second-home/shared)
├── supabase/
│   ├── config.toml      # Local Supabase CLI configuration
│   ├── functions/       # Deno Edge Functions + shared helpers
│   ├── migrations/      # Timestamped PostgreSQL + PostGIS migrations
│   └── seed/            # Seed data
├── docs/                # Authoritative product, schema, and security specifications
└── AGENTS.md            # AI coding agent instructions and guardrails
```

For authoritative product, schema, and security specifications, see `docs/`:

- [`docs/00_project_handoff.md`](docs/00_project_handoff.md) — Strategy, tech stack, and execution sequence
- [`docs/01_user_flows_core_funnel.md`](docs/01_user_flows_core_funnel.md) — Web, mobile onboarding, and discovery flows
- [`docs/02_mvp_feature_matrix.md`](docs/02_mvp_feature_matrix.md) — Feature matrix, non-goals, and definition of done
- [`docs/03_data_privacy_schema.md`](docs/03_data_privacy_schema.md) — SQL schema, RPCs, RLS, and views
- [`docs/04_anti_abuse_device_integrity_trust_architecture.md`](docs/04_anti_abuse_device_integrity_trust_architecture.md) — Attestation, geofence, rate limits, and trust

---

## Developing

### Prerequisites

- **Node.js**: `>= 22` (Node 24 LTS recommended; see `.nvmrc`)
- **pnpm**: `10.32.1` (workspace manager with Turborepo)
- **Docker**: Required for running the local Supabase stack
- **Mobile tooling** (optional, for native builds): Xcode (macOS/iOS), Android Studio, and EAS CLI

### 1. Install Dependencies

```bash
pnpm install
```

> **Windows PowerShell**: If script execution is restricted, use `pnpm.cmd` instead of `pnpm`.

### 2. Configure Environment Variables

Copy each `.env.example` file and fill in your local/project values (never commit `.env` files):

- **Web (`apps/web/.env.example` → `apps/web/.env.local`)**:
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_MAPBOX_TOKEN`, `NEXT_PUBLIC_APP_ORIGIN`, store URLs, `WEB_PROXY_RATE_LIMIT_SECRET`, `APPLE_TEAM_ID`, `ANDROID_SHA256_CERT_FINGERPRINTS`
- **Mobile (`apps/mobile/.env.example` → `apps/mobile/.env`)**:
  - `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_MAPBOX_TOKEN`, Google OAuth client IDs, legal URLs
- **Edge Functions (`supabase/functions/.env.example` → `supabase/functions/.env`)**:
  - Upstash Redis (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`), Apple App Attest / Sign in with Apple, Google Play Integrity (`GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_SERVICE_ACCOUNT_JSON`), `ATTESTATION_MODE`, `WEB_PROXY_RATE_LIMIT_SECRET`, `EXPO_ACCESS_TOKEN`, and WhatsApp Business credentials

### 3. Start Local Supabase (Database & Edge Functions)

The Supabase CLI is included in root `devDependencies`:

```bash
# Start local Postgres 17 + PostGIS (54322) and Supabase API (54321)
pnpm supabase start

# Apply migrations and seed data
pnpm supabase db reset

# Serve Edge Functions locally
pnpm supabase functions serve --env-file supabase/functions/.env
```

To create a new migration:

```bash
pnpm supabase migration new <migration_name>
```

### 4. Run the Apps

```bash
# Start Next.js web app
pnpm dev:web

# Start Expo dev server for mobile
pnpm dev:mobile
```

Mobile-specific commands:

```bash
pnpm --filter @second-home/mobile ios
pnpm --filter @second-home/mobile android
pnpm --filter @second-home/mobile prebuild:clean   # Regenerate ios/android native projects
```

### 5. Linting, Typechecking & Formatting

```bash
pnpm typecheck
pnpm lint
pnpm format          # Format with Prettier
pnpm format:check    # Verify formatting without modifying files
```

---

## Testing

Unit tests use **Vitest** and cover `@second-home/shared`, Supabase Edge Function handlers (`supabase/functions/**/*.test.ts`), and `@second-home/web`.

```bash
# Run all tests across the workspace via Turborepo
pnpm test

# Run tests for a specific package
pnpm --filter @second-home/shared test
pnpm --filter @second-home/web test
```

Run the full verification suite before committing or opening a PR:

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

---

## Deployment

### 1. Supabase (Database & Edge Functions)

Link your remote Supabase project and push schema migrations, secrets, and Edge Functions:

```bash
pnpm supabase link --project-ref <your-project-ref>
pnpm supabase db push

# Set Edge Function secrets (see supabase/functions/.env.example for all keys)
pnpm supabase secrets set --env-file supabase/functions/.env

# Deploy all Edge Functions
pnpm supabase functions deploy
```

### 2. Web (`apps/web` on Vercel)

Deploy `apps/web` to Vercel with:

- **Build command**: `pnpm build` (or `turbo run build --filter=@second-home/web`)
- **Environment variables**: Set all variables from `apps/web/.env.example` in Vercel project settings.
  - Ensure `NEXT_PUBLIC_MAPBOX_TOKEN` is restricted to your production domains.
  - Set `APPLE_TEAM_ID` and `ANDROID_SHA256_CERT_FINGERPRINTS` so `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` serve valid Universal Links / App Links configuration.

### 3. Mobile (`apps/mobile` via EAS Build)

Build profiles (`development`, `preview`, `production`) are configured in `apps/mobile/eas.json`. From `apps/mobile`:

```bash
# Build iOS and Android production binaries (Android produces an app-bundle)
eas build --platform all --profile production

# Submit to App Store Connect and Google Play
eas submit --platform all --profile production
```
