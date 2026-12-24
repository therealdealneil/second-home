---
type: "Reference"
title: "Overview and Architecture"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-f4094462c0de6476d926c929
    resource: repo://.agents/hooks.json
  - id: openwiki-source-2a568fba5a76001cbe011ebb
    resource: repo://.agents/scripts/copy-worktree-envs.mjs
  - id: openwiki-source-8037e2358a2c4f9b2c722a11
    resource: repo://AGENTS.md
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-c83ceec2d47257f066951051
    resource: repo://packages/shared/package.json
  - id: openwiki-source-40275cb92c3610938f16ade3
    resource: repo://pnpm-workspace.yaml
  - id: openwiki-source-440ae1e215cb02721dda855c
    resource: repo://turbo.json
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Overview and Architecture

**Second Home** is a dual-location community discovery platform for the Gujarat -> Greater San Antonio, TX corridor. It connects diaspora families who are neighbors in Greater San Antonio and former neighbors in Gujarat.

## Monorepo Layout

The repository is a **pnpm** workspace (`pnpm@10.32.1`, Node `>=22`) orchestrated by **Turborepo** (`package.json`, `pnpm-workspace.yaml`, `turbo.json`):

| Path | Package / Runtime | Purpose |
| :--- | :--- | :--- |
| `apps/mobile` | `@second-home/mobile` (Expo / React Native / Expo Router) | Authenticated onboarding, hardware GPS verification, household creation/joining, dual-radius discovery, F-15 hometown share cards, F-16 community pins, and WhatsApp handoff. |
| `apps/web` | `@second-home/web` (Next.js App Router / Tailwind CSS) | Read-only viral preview map using k-anonymous H3 hex clusters (`>= 2` households per cell), peer-confirmed F-16 community spots, expansion-metro waitlist, and QR handoff to mobile. |
| `packages/shared` | `@second-home/shared` (Platform-agnostic TypeScript) | Shared enums, Zod schemas, spatial constants, H3 helpers, Gujarat gazetteer data, and pure state/discovery helpers. Imported directly from `src/index.ts` without a separate build step. |
| `supabase/migrations` | Supabase Postgres 17 + PostGIS | Timestamped SQL migrations, RLS policies, column-level privilege grants, views, triggers, and `SECURITY DEFINER` RPCs. |
| `supabase/functions` | Deno (outside pnpm workspaces) | 16 Edge Functions handling device attestation, nonces, rate limiting (Upstash Redis), GPS gating, F-14 match alerts, F-16 community pins, and write mutations. |
| `.agents/` | Agent hooks and scripts | `SessionStart` hook (`hooks.json` -> `copy-worktree-envs.mjs`) that copies mobile and web `.env` files into new worktrees. |
| `docs/` | Markdown specifications | Authoritative product, flow, schema, and trust specifications (`00_project_handoff.md` through `04_anti_abuse_device_integrity_trust_architecture.md`). |

## Architectural Boundaries & Privacy Guardrails

1. **Mobile-only writes**: Account registration, household creation, community pin creation, and connection requests happen exclusively in `@second-home/mobile` via attested Edge Functions. `@second-home/web` is strictly read-only (aside from expansion-metro waitlist signups).
2. **Location fuzzing**: `households.exact_current_geog` is never exposed to clients. `households.public_current_geog` is fuzzed once (0.5–1.5 mi) at household creation and never recomputed on read.
3. **k-Anonymous web heatmaps & peer-confirmed spots**: Web maps query `web_h3_density_view` / `web_h3_cell_totals_view` at H3 resolution 7, suppressing any cell with fewer than 2 distinct active households, and surface F-16 community spots only after peer confirmation (`>= 2` endorsements from distinct households via `web_community_pins_view`).
4. **Phone privacy & WhatsApp handoff**: There is no in-app chat. `users.phone_e164` is never exposed on table queries; it is released only via `get_whatsapp_handoff_link` after a mutually accepted connection (or to `service_role` for opted-in F-14 match alerts).
5. **Attestation & nonces**: Write mutations (`create-household`, `join-household`, `send-connection-request`, `create-community-pin`) require Apple App Attest or Google Play Integrity verification plus a single-use 60-second nonce.
6. **Spatial & content clamps**: Discovery queries clamp current radius to 40,233 m (25 mi), hometown radius to 80,467 m (50 mi), and `LIMIT 100`. Icebreakers and community pin notes reject URLs and phone numbers.
7. **Database privilege lockdown**: Every table enables RLS on creation, revokes table-level grants from `anon`/`authenticated`, and grants `SELECT` or `UPDATE` only on explicit safe column lists.
