---
type: "Reference"
title: "Web Preview App (`@second-home/web`)"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-999f60ece775e48a66373ded
    resource: repo://apps/web/next.config.ts
  - id: openwiki-source-7834881e61eec83dd4830a62
    resource: repo://apps/web/src/app/api/community-pins/route.ts
  - id: openwiki-source-ab7e231959615cf64a43093e
    resource: repo://apps/web/src/app/api/h3-density/route.ts
  - id: openwiki-source-eaafe29dcb4d2da66ce27bfb
    resource: repo://apps/web/src/app/api/waitlist/route.ts
  - id: openwiki-source-deba80bf5b4e6fbdad344120
    resource: repo://apps/web/src/app/page.tsx
  - id: openwiki-source-19a07c60cd171f07c764ed87
    resource: repo://apps/web/src/lib/communityPins.ts
  - id: openwiki-source-e113cbb195c82a4c6d75cde8
    resource: repo://apps/web/src/lib/h3Density.ts
  - id: openwiki-source-2d1fcfaed86242392908507d
    resource: repo://apps/web/src/lib/waitlist.ts
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Web Preview App (`@second-home/web`)

`@second-home/web` (`apps/web/package.json`) is a Next.js 16 App Router application using React 19, Tailwind CSS v4 (`@tailwindcss/turbopack`), `mapbox-gl`, and `qrcode`. It is **strictly read-only**: users cannot register accounts or create pins on the web.

## Next.js Configuration (`apps/web/next.config.ts`)

- Transpiles `@second-home/shared` directly from TypeScript source (`transpilePackages: ["@second-home/shared"]`).
- Enables `cacheComponents: true` and `partialPrefetching: true`.
- Configures `application/json; charset=utf-8` and `X-Content-Type-Options: nosniff` headers for `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`.

## Routes and API

- **`/` (`apps/web/src/app/page.tsx`)**: Server Component rendering JSON-LD metadata and a `Suspense`-wrapped `MapWorkspaceSection` that fetches initial k-anonymous H3 density cells (`fetchWebH3Density()`) and peer-confirmed community spots (`fetchWebCommunityPins()`) and passes them to `WebPreviewExplorer`.
- **`/api/h3-density` (`apps/web/src/app/api/h3-density/route.ts`)**: `GET` route validating an optional `district` query parameter against `GujaratDistrictSchema`, extracting the visitor IP via `extractVisitorIp` (`apps/web/src/lib/requestIp.ts`), and calling `fetchWebH3Density`. Returns HTTP 400 on invalid district, 429 on rate limit, 503 on upstream failure, or 200 with `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`.
- **`/api/community-pins` (`apps/web/src/app/api/community-pins/route.ts`)**: `GET` route validating an optional `category` query parameter against `CommunityPinCategorySchema` and delegating to `fetchWebCommunityPins` (`apps/web/src/lib/communityPins.ts`).
- **`/api/waitlist` (`apps/web/src/app/api/waitlist/route.ts`) & `/waitlist` (`apps/web/src/app/waitlist/page.tsx`)**: `POST` proxy (`submitWebWaitlistSignup` in `apps/web/src/lib/waitlist.ts`) and dedicated waitlist page for expansion metros.
- **`/join-household` (`apps/web/src/app/join-household/page.tsx`)**: Deep-link landing page that hands visitors off to the mobile app via QR code / universal link.
- **`/.well-known/apple-app-site-association` & `/.well-known/assetlinks.json`**: Serve iOS Universal Links and Android App Links manifests (helpers in `apps/web/src/lib/wellKnown.ts`).
- **`/privacy`, `/terms`, `robots.ts`, `sitemap.ts`**: Legal pages (linked from `SiteFooter`) and SEO metadata.

## Data Fetching and Components

- **`apps/web/src/lib/h3Density.ts`**: `fetchWebH3Density` calls `GET ${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/web-h3-density`, forwarding `x-secondhome-proxy-secret` (`WEB_PROXY_RATE_LIMIT_SECRET`) and `x-secondhome-client-ip` from the server so the Edge Function can rate-limit by visitor IP. When Supabase env vars are absent, it falls back to `SAMPLE_WEB_H3_DENSITY_ROWS` (`source: "preview"`).
- **`apps/web/src/lib/communityPins.ts`**: `fetchWebCommunityPins` calls `GET ${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/web-community-pins` with proxy secret and client IP headers, falling back to `SAMPLE_COMMUNITY_PINS` (`apps/web/src/lib/sampleCommunityPins.ts`) when Supabase env vars are absent.
- **UI Components (`apps/web/src/components/`)**:
  - `SiteHeader.tsx` & `SiteFooter.tsx`: Shared navigation header and footer linking `/privacy`, `/terms`, and `/waitlist`.
  - `WebPreviewExplorer.tsx`: Coordinates Gujarat origin filtering, neighborhood quick-jump, hex selection, and F-16 community pin browsing.
  - `SanAntonioHexMap.tsx`: Renders Mapbox GL H3 resolution-7 hex polygons (`>= 2` households per cell) and peer-confirmed community spot markers.
  - `CommunityPinsPanel.tsx`: Displays category-filtered F-16 community spots alongside the preview map.
  - `GujaratOriginPicker.tsx`, `NeighborhoodQuickJump.tsx`, `HexClusterDetailCard.tsx`
  - `MetroWaitlistForm.tsx` & `WaitlistModal.tsx`: Expansion-metro waitlist capture.
  - `MobileHandoffModal.tsx` & `QrCodeSvg.tsx`: Generates QR codes (`apps/web/src/lib/mobileHandoff.ts`) to hand desktop/mobile web visitors to the Expo mobile app.
