import {
  COMMUNITY_PIN_CATEGORY_META,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  type HouseholdConnectionBadge,
} from "@second-home/shared";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { COLORS, RADII, TYPOGRAPHY } from "@/theme/tokens";
import type { MapCanvasProps } from "./MapCanvas";

const BADGE_LABEL: Record<Exclude<HouseholdConnectionBadge, null>, string> = {
  known_friend: "Friend",
  connected: "Connected",
  incoming_pending: "Request",
  outgoing_pending: "Sent",
};

// Web stub: mobile registration and pin creation are native-only per AGENTS.md guardrail #3.
export function MapCanvas({
  mapRegion = "san_antonio",
  cameraTarget = {
    center: SAN_ANTONIO_DEFAULT_CENTER,
    zoomLevel: SAN_ANTONIO_DEFAULT_ZOOM,
    key: 0,
  },
  syncCamera = null,
  privacyRing = null,
  originAnchor = null,
  blurredPins = [],
  onPressBlurredPin,
  discoveryPins = [],
  gujaratPins = [],
  connectionBadgesByHouseholdId,
  onPressDiscoveryPin,
  communityPins = [],
  onPressCommunityPin,
}: MapCanvasProps) {
  const displayFocus = syncCamera ?? cameraTarget;

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>SECOND HOME MOBILE</Text>
        <Text style={styles.title}>
          {mapRegion === "gujarat" ? "Gujarat Hometown Map Preview" : "San Antonio Map Preview"}
        </Text>
        <Text style={styles.body}>
          Interactive Mapbox discovery & pin verification run on iOS and Android builds.
        </Text>
        <Text style={styles.meta}>
          {displayFocus.center.lat.toFixed(4)}, {displayFocus.center.lng.toFixed(4)} · z
          {displayFocus.zoomLevel}
        </Text>

        {privacyRing ? (
          <Text style={styles.ringMeta}>
            Privacy ring: ~{privacyRing.radiusMiles.toFixed(1)} mi at{" "}
            {privacyRing.center.lat.toFixed(4)}, {privacyRing.center.lng.toFixed(4)}
          </Text>
        ) : null}

        {originAnchor ? (
          <Text style={styles.originMeta}>Your Gujarat hometown: {originAnchor.label}</Text>
        ) : null}

        {blurredPins.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pinsRow}
          >
            {blurredPins.slice(0, 6).map((pin) => (
              <Pressable
                key={pin.householdId}
                style={styles.pinChip}
                onPress={() => onPressBlurredPin?.(pin.householdId)}
              >
                <Text style={styles.pinChipText}>
                  Blurred pin · {pin.distanceMiles.toFixed(1)} mi
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {mapRegion === "gujarat" && gujaratPins.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pinsRow}
          >
            {gujaratPins.slice(0, 6).map((pin) => {
              const badge = connectionBadgesByHouseholdId?.[pin.householdId] ?? null;
              return (
                <Pressable
                  key={pin.pinId}
                  style={styles.pinChip}
                  onPress={() => onPressDiscoveryPin?.(pin.householdId)}
                >
                  <Text style={styles.pinChipText}>
                    {pin.displayLabel} · {pin.hometownDistrict}
                    {badge ? ` · ${BADGE_LABEL[badge]}` : ""}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {mapRegion === "san_antonio" && discoveryPins.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pinsRow}
          >
            {discoveryPins.slice(0, 6).map((pin) => {
              const badge = connectionBadgesByHouseholdId?.[pin.householdId] ?? null;
              return (
                <Pressable
                  key={pin.householdId}
                  style={styles.pinChip}
                  onPress={() => onPressDiscoveryPin?.(pin.householdId)}
                >
                  <Text style={styles.pinChipText}>
                    {pin.displayLabel} · {pin.distanceMiles.toFixed(1)} mi
                    {badge ? ` · ${BADGE_LABEL[badge]}` : ""}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {mapRegion === "san_antonio" && communityPins.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pinsRow}
          >
            {communityPins.slice(0, 6).map((pin) => (
              <Pressable
                key={pin.id}
                style={styles.pinChip}
                onPress={() => onPressCommunityPin?.(pin.id)}
              >
                <Text style={styles.pinChipText}>
                  {pin.name} · {COMMUNITY_PIN_CATEGORY_META[pin.category].shortLabel}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 20,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: COLORS.primary,
  },
  title: {
    ...TYPOGRAPHY.cardTitle,
    color: COLORS.ink,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.muted,
  },
  meta: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.subtle,
  },
  ringMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.secondary,
  },
  originMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.amberDark,
  },
  pinsRow: {
    gap: 8,
    paddingTop: 4,
  },
  pinChip: {
    backgroundColor: COLORS.secondaryBg,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  pinChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.secondaryTextDark,
  },
});
