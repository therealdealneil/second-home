import { Ionicons } from "@expo/vector-icons";
import type { ConfirmedNeighborhood, LatLng } from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { LocationCaptureStatus } from "@/hooks/useSanAntonioLocation";
import { COLORS, RADII, TYPOGRAPHY } from "@/theme/tokens";

const DEV_PRESETS: readonly { label: string; point: LatLng }[] = [
  { label: "Med Center", point: { lat: 29.5124, lng: -98.5742 } },
  { label: "Stone Oak", point: { lat: 29.6472, lng: -98.4864 } },
  { label: "NW SA", point: { lat: 29.5562, lng: -98.6684 } },
  { label: "Austin (Waitlist)", point: { lat: 30.2672, lng: -97.7431 } },
];

type NeighborhoodConfirmCardProps = {
  status: LocationCaptureStatus;
  candidate: ConfirmedNeighborhood | null;
  offsetMiles: number | null;
  errorMessage: string | null;
  onCaptureGps: () => void;
  onConfirm: (neighborhood: ConfirmedNeighborhood) => void;
  onRecenter: () => void;
  onOpenWaitlist: () => void;
  onSimulateGps: (point: LatLng) => void;
};

export function NeighborhoodConfirmCard({
  status,
  candidate,
  errorMessage,
  onCaptureGps,
  onConfirm,
  onRecenter,
  onOpenWaitlist,
  onSimulateGps,
}: NeighborhoodConfirmCardProps) {
  const isSnapped = status === "snapped" && candidate !== null;
  const isLocating = status === "locating";

  function handleConfirmPress() {
    if (!candidate) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onConfirm(candidate);
  }

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>STEP 1 OF 2 · SAN ANTONIO PRESENCE</Text>

      {isSnapped ? (
        <>
          <Text style={styles.title}>Near {candidate.label}</Text>
          <View style={styles.privacyBanner}>
            <Ionicons name="shield-checkmark" size={16} color={COLORS.secondary} />
            <Text style={styles.privacyBannerText}>
              ~1 mi privacy zone · Exact address stays private
            </Text>
          </View>
          <Text style={styles.body}>
            Drag the map slightly if you want to fine-tune within your local area, then confirm your
            neighborhood.
          </Text>

          <View style={styles.actionsRow}>
            <Pressable style={styles.primaryButton} onPress={handleConfirmPress}>
              <Text style={styles.primaryButtonText}>Confirm Neighborhood</Text>
            </Pressable>
            <Pressable
              style={styles.iconButton}
              onPress={onRecenter}
              accessibilityLabel="Re-center"
            >
              <Ionicons name="locate" size={18} color={COLORS.ink} />
            </Pressable>
            <Pressable
              style={styles.iconButton}
              onPress={onCaptureGps}
              accessibilityLabel="Refresh GPS"
            >
              <Ionicons name="refresh" size={18} color={COLORS.ink} />
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <Text style={styles.title}>Confirm your neighborhood in San Antonio</Text>
          <Text style={styles.body}>
            We check your hardware GPS once and snap your pin inside a 0.5–1.5 mi privacy ring. Your
            exact home coordinates are never shared.
          </Text>

          {errorMessage ? (
            <View style={styles.errorBanner}>
              <Ionicons name="warning" size={16} color={COLORS.amberDark} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              style={[styles.primaryButton, isLocating && styles.buttonDisabled]}
              onPress={onCaptureGps}
              disabled={isLocating}
            >
              {isLocating ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Ionicons name="navigate" size={16} color={COLORS.white} />
              )}
              <Text style={styles.primaryButtonText}>
                {isLocating ? "Locating..." : "Confirm My Location"}
              </Text>
            </Pressable>

            <Pressable style={styles.secondaryButton} onPress={onOpenWaitlist}>
              <Text style={styles.secondaryButtonText}>Outside SA?</Text>
            </Pressable>
          </View>
        </>
      )}

      {__DEV__ ? (
        <View style={styles.devRow}>
          <Text style={styles.devLabel}>DEV GPS:</Text>
          {DEV_PRESETS.map((preset) => (
            <Pressable
              key={preset.label}
              style={styles.devChip}
              onPress={() => onSimulateGps(preset.point)}
            >
              <Text style={styles.devChipText}>{preset.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.hudCard,
    borderRadius: 22,
    padding: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  eyebrow: {
    ...TYPOGRAPHY.eyebrow,
    color: COLORS.primary,
  },
  title: {
    ...TYPOGRAPHY.cardTitle,
    color: COLORS.ink,
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.muted,
  },
  privacyBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.secondaryBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  privacyBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.secondaryTextDark,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.amberBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    color: COLORS.amberDark,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  primaryButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: RADII.pill,
  },
  buttonDisabled: {
    opacity: 0.75,
  },
  primaryButtonText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryButton: {
    backgroundColor: COLORS.surfaceAlt,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secondaryButtonText: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "600",
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  devRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  devLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: COLORS.subtle,
  },
  devChip: {
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  devChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
});
