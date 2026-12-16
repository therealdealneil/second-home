---
type: "Reference"
title: "Mobile App (`@second-home/mobile`)"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-16T01:57:14.012Z
sources:
  - id: openwiki-source-8bba130d60dd73915f13b293
    resource: repo://apps/mobile/src/app/_layout.tsx
  - id: openwiki-source-df7d49425e58c8e6f3d117db
    resource: repo://apps/mobile/src/hooks/useSanAntonioLocation.ts
  - id: openwiki-source-789bdac4584fc8e6d25daf1c
    resource: repo://apps/mobile/src/lib/attestation.ts
  - id: openwiki-source-3d529dc5e66a52f3bdcee3ff
    resource: repo://apps/mobile/src/lib/whatsappHandoff.ts
  - id: openwiki-source-c9f807ea8a21c7c1fda1cdde
    resource: repo://apps/mobile/src/state/AppFlowContext.tsx
generated: { by: "antigravity", at: "2026-12-16T01:57:14.012Z" }
---

# Mobile App (`@second-home/mobile`)

`@second-home/mobile` is the Expo / React Native client (`apps/mobile/package.json`) and the **only** surface where users register, verify hardware GPS, create or join households, and send connection requests.

## Configuration and Navigation

- **Expo Config (`apps/mobile/app.config.ts`)**: Dynamically configures the `@react-native-google-signin/google-signin` iOS URL scheme from `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` while preserving `app.json` defaults (`name: "Second Home"`, `slug: "second-home"`).
- **Root Layout (`apps/mobile/src/app/_layout.tsx`)**: Wraps the app in `ErrorBoundary`, `GestureHandlerRootView`, `SafeAreaProvider`, and `AppFlowProvider`, registers `NotificationNavigationBridge` for tap-to-route push notifications, and defines an Expo Router `Stack` with:
  - Full-screen routes: `index` (main map, onboarding overlays, and discovery HUD) and `join-household` (deep-link household invite flow).
  - Form-sheet modal routes (`presentation: "formSheet"`): `auth`, `household/[id]`, `filters`, `waitlist`, `account`, and `requests`.

## State Management (`apps/mobile/src/state/AppFlowContext.tsx`)

`AppFlowProvider` bridges the pure `appFlowReducer` state machine from `@second-home/shared` with:
- Persistence in `AsyncStorage` (`second_home.app_flow.v1` via `parsePersistedFlowSnapshot` / `serializeFlowSnapshot`).
- Supabase auth session, `accountStatus` (`quarantined`, `active`, `paused`, `suspended`), and `myHousehold` summary (`get_my_household_invite_code` for household admins).
- Live discovery data (`liveHouseholds` via `map-query`), connections (`liveConnectionsByUserId`), and incoming pending requests.
- Push token registration/unregistration (`apps/mobile/src/lib/notifications.ts`) and account lifecycle actions (Ghost Mode, account deletion).

## Key Libraries and Hooks

- **San Antonio GPS Hook (`apps/mobile/src/hooks/useSanAntonioLocation.ts`)**: Captures hardware GPS fixes via `expo-location`, validates them with `validateCapturedGpsFix` (rejecting mock GPS and non-San-Antonio fixes, triggering waitlist handoff), infers the neighborhood, and clamps manual pin adjustments (`clampLocalAdjustment`).
- **Device Attestation (`apps/mobile/src/lib/attestation.ts`)**: `buildSignedAttestation` requests a single-use 60s nonce from `GET /auth-challenge` and hashes the canonicalized payload with `expo-crypto` (`SHA-256`). Development builds attach `client-attested:<nonce>` for `ATTESTATION_MODE=dev_bypass`; release builds (`!__DEV__`) throw until native App Attest / Play Integrity modules are linked.
- **Map Rendering (`apps/mobile/src/components/MapCanvas.tsx` / `MapCanvas.web.tsx`)**: Native map canvas backed by `@rnmapbox/maps` (with a web fallback).
- **Onboarding & Discovery UI**:
  - `components/onboarding/NeighborhoodConfirmCard.tsx`, `GujaratAutocompleteCard.tsx`, `BlurredPreviewCard.tsx`, `PersonalizeCard.tsx`
  - `components/discovery/DiscoveryHud.tsx`
- **WhatsApp Handoff (`apps/mobile/src/lib/whatsappHandoff.ts`)**: `openWhatsappUrl` validates that the server-returned URL starts with `https://wa.me/` before opening it via `expo-linking`.
- **Auth & API (`apps/mobile/src/lib/auth.ts`, `apps/mobile/src/lib/api.ts`, `apps/mobile/src/lib/supabase.ts`)**: Wraps Supabase Auth (Apple, Google, SMS OTP), Edge Function invocations, and explicit-column PostgREST/RPC queries.
