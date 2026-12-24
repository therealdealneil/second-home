---
type: "Reference"
title: "Quickstart"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-7c03237a6b57ffb3e526a51b
    resource: repo://.nvmrc
  - id: openwiki-source-064a5295ab406ed3f8be3288
    resource: repo://apps/mobile/.env.example
  - id: openwiki-source-37186b9bfb98e1af333ad420
    resource: repo://apps/web/.env.example
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-40275cb92c3610938f16ade3
    resource: repo://pnpm-workspace.yaml
  - id: openwiki-source-0bf374503e8394b90fa04a7c
    resource: repo://supabase/functions/.env.example
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Quickstart

## Prerequisites

- **Node.js**: `>=22` (`package.json`), with Node 24 LTS recommended (`.nvmrc`).
- **Package Manager**: `pnpm@10.32.1` (`package.json`). On Windows PowerShell, if script execution is restricted, use `pnpm.cmd` / `npm.cmd`.
- **Supabase CLI**: Included as a devDependency (`supabase` `^3.2.0` in `package.json`, allowlisted in `pnpm-workspace.yaml`).

## 1. Install Dependencies

Run from the repository root:

```bash
pnpm install
```

## 2. Configure Environment Variables

Copy each `.env.example` to `.env` (never commit `.env` files):

- **Web (`apps/web/.env.example`)**:
  - Public: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_MAPBOX_TOKEN`, `NEXT_PUBLIC_APP_ORIGIN`, `NEXT_PUBLIC_IOS_APP_STORE_URL`, `NEXT_PUBLIC_ANDROID_PLAY_STORE_URL`
  - Server-only: `WEB_PROXY_RATE_LIMIT_SECRET`, `APPLE_TEAM_ID`, `ANDROID_SHA256_CERT_FINGERPRINTS`
- **Mobile (`apps/mobile/.env.example`)**:
  - `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_MAPBOX_TOKEN`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER`, `EXPO_PUBLIC_PRIVACY_POLICY_URL`, `EXPO_PUBLIC_TERMS_URL`
- **Supabase Edge Functions (`supabase/functions/.env.example`)**:
  - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `APPLE_APP_ID`, `APPLE_APP_ATTEST_ENV`, `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `ATTESTATION_MODE` (`enforce` or `dev_bypass`), `WEB_PROXY_RATE_LIMIT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`, `EXPO_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_PHONE_NUMBER_ID`, `WHATSAPP_MATCH_ALERT_TEMPLATE_NAME`

> **Worktree auto-copy hook**: `.agents/hooks.json` runs `.agents/scripts/copy-worktree-envs.mjs` on `SessionStart` to automatically copy `apps/mobile/.env` and `apps/web/.env.local` from the main repository root into secondary git worktrees when absent.

## 3. Run Local Development Servers

- **Web preview (`@second-home/web`)**:
  ```bash
  pnpm dev:web
  ```
- **Mobile (`@second-home/mobile`)**:
  ```bash
  pnpm dev:mobile
  ```
- **Regenerate native mobile projects** (after bundle ID or domain changes):
  ```bash
  pnpm --filter @second-home/mobile prebuild:clean
  ```
- **Create a new Supabase migration**:
  ```bash
  pnpm supabase migration new <name>
  ```

## 4. Verify Changes

Run the full check suite from the repository root:

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm build          # required for web or shared changes
pnpm format:check   # Prettier check
```
