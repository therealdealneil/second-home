---
type: "Reference"
title: "Mobile App (`@second-home/mobile`)"
openwiki_generated: true
verified:
  - by: openwiki/0.9.0
    at: 2026-12-24T19:24:51.168Z
sources:
  - id: openwiki-source-3d758e6e608d843cf6d22f06
    resource: repo://apps/mobile/plugins/withWindowsCmakeVersion.js
  - id: openwiki-source-8bba130d60dd73915f13b293
    resource: repo://apps/mobile/src/app/_layout.tsx
  - id: openwiki-source-8398cb9cef596d0039bd684c
    resource: repo://apps/mobile/src/components/AppBottomSheet.tsx
  - id: openwiki-source-0200dfb4c81ca70409395313
    resource: repo://apps/mobile/src/hooks/useForegroundGpsHeartbeat.ts
  - id: openwiki-source-df7d49425e58c8e6f3d117db
    resource: repo://apps/mobile/src/hooks/useSanAntonioLocation.ts
  - id: openwiki-source-789bdac4584fc8e6d25daf1c
    resource: repo://apps/mobile/src/lib/attestation.ts
  - id: openwiki-source-3d529dc5e66a52f3bdcee3ff
    resource: repo://apps/mobile/src/lib/whatsappHandoff.ts
  - id: openwiki-source-c9f807ea8a21c7c1fda1cdde
    resource: repo://apps/mobile/src/state/AppFlowContext.tsx
generated: { by: "antigravity", at: "2026-12-24T19:24:51.168Z" }
---

# Mobile App (`@second-home/mobile`)

`@second-home/mobile` is the Expo / React Native client (`apps/mobile/package.json`) and the **only** surface where users register, verify hardware GPS, create or join households, and send connection requests.

## Configuration and Navigation

- **Expo Config (`apps/mobile/app.config.ts`)**: Dynamically configures the `@react-native-google-signin/google-signin` iOS URL scheme from `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` while preserving `app.json` defaults (`name: "Second Home"`, `slug: "second-home"`).
- **Root Layout (`apps/mobile/src/app/_layout.tsx`)**: Wraps the app in `ErrorBoundary`, `GestureHandlerRootView`, `SafeAreaProvider`, and `AppFlowProvider`, calls `warmUpDeviceAttestation()` on mount, registers `NotificationNavigationBridge` for tap-to-route push notifications, and defines an Expo Router `Stack` with:
  - Full-screen routes: `index` (main map, onboarding overlays, and discovery HUD) and `join-household` (deep-link household invite flow).
  - `@gorhom/bottom-sheet` transparent modal drawer routes (`presentation: "transparentModal"`, wrapped by `AppBottomSheet` and `SheetScrollView` / `BottomSheetTextInput`): `auth`, `household/[id]`, `filters`, `waitlist`, `account`, `requests`, and `hometown-card` (F-15).
  - Native `formSheet` modal routes: `community-pin/[id]` and `add-community-pin` (F-16).
- **Windows CMake Plugin (`apps/mobile/plugins/withWindowsCmakeVersion.js`)**: Pins CMake `3.31.6` (Ninja `1.12.1`) via AGP 9's `androidComponents.finalizeDsl` on Windows without overriding `sub.layout.buildDirectory` so React Native codegen headers remain in place.

## State Management (`apps/mobile/src/state/AppFlowContext.tsx`)

`AppFlowProvider` bridges the pure `appFlowReducer` state machine from `@second-home/shared` with:
- Persistence in `AsyncStorage` (`second_home.app_flow.v1` via `parsePersistedFlowSnapshot` / `serializeFlowSnapshot`).
- Supabase auth session, `accountStatus` (`quarantined`, `active`, `paused`, `suspended`), and `myHousehold` summary (`get_my_household_invite_code` for household admins).
- Live discovery data (`liveHouseholds` via `map-query`), F-16 community pins (`liveCommunityPins`, endorsement/report actions), connections (`liveConnectionsByUserId`), and incoming pending requests.
- Foreground GPS heartbeat integration (`useForegroundGpsHeartbeat`) and 48-hour peer vouching eligibility (`VouchPromptBanner`, `getEligibleVouchCandidates`, `getVouchEligibility`).
- Push token registration/unregistration (`apps/mobile/src/lib/notifications.ts`) and account lifecycle actions (Ghost Mode, account deletion).

## Key Libraries and Hooks

- **San Antonio GPS Hook (`apps/mobile/src/hooks/useSanAntonioLocation.ts`)**: Captures hardware GPS fixes via `expo-location`, validates them with `validateCapturedGpsFix` (rejecting mock GPS and non-San-Antonio fixes, triggering waitlist handoff), infers the neighborhood, and clamps manual pin adjustments (`clampLocalAdjustment`).
- **Foreground GPS Heartbeat (`apps/mobile/src/hooks/useForegroundGpsHeartbeat.ts`)**: Silently captures foreground GPS fixes on launch and app resume (without prompting for permissions) and invokes `gps-heartbeat` so returning users can earn `Verified Local` and `Hometown Visit` badges.
- **Device Attestation (`apps/mobile/src/lib/attestation.ts`)**: `buildSignedAttestation` requests a single-use 60s nonce from `GET /auth-challenge`, computes a canonical `SHA-256` `payloadHash` with `expo-crypto`, and signs via `@expo/app-integrity` (enrolling/asserting Apple App Attest keys in `SecureStore` on iOS, or Google Play Integrity via `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` on Android). `__DEV__` builds fall back to `client-attested:<nonce>` when native attestation is unavailable; release builds (`!__DEV__`) require native attestation.
- **Map Rendering (`apps/mobile/src/components/MapCanvas.tsx` / `MapCanvas.web.tsx`)**: Native map canvas backed by `@rnmapbox/maps` (with a web fallback), rendering household pins and F-16 community spot pins.
- **Onboarding, Discovery & Share UI**:
  - `components/onboarding/NeighborhoodConfirmCard.tsx`, `GujaratAutocompleteCard.tsx`, `BlurredPreviewCard.tsx`, `PersonalizeCard.tsx`
  - `components/discovery/DiscoveryHud.tsx` and `components/discovery/VouchPromptBanner.tsx` (48h peer vouching prompt)
  - `components/share/HometownShareCard.tsx` and `lib/hometownCardShare.ts` (F-15 shareable hometown card)
- **WhatsApp Handoff (`apps/mobile/src/lib/whatsappHandoff.ts`)**: `openWhatsappUrl` validates that the server-returned URL starts with `https://wa.me/` before opening it via `expo-linking`.
- **Auth & API (`apps/mobile/src/lib/auth.ts`, `apps/mobile/src/lib/api.ts`, `apps/mobile/src/lib/supabase.ts`)**: Wraps Supabase Auth (Apple, Google, SMS OTP), Edge Function invocations, and explicit-column PostgREST/RPC queries.
