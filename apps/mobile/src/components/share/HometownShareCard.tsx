import { Ionicons } from "@expo/vector-icons";
import type { HometownCardFormat, HometownCardModel } from "@second-home/shared";
import { forwardRef, type ComponentRef } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

export type HometownShareCardRef = ComponentRef<typeof View>;

type HometownShareCardProps = {
  model: HometownCardModel;
  format: HometownCardFormat;
};

/**
 * Branded, privacy-safe share card rendered for PNG capture via `react-native-view-shot`.
 *
 * `collapsable={false}` is required on the root container so Android does not
 * flatten the view hierarchy before native capture.
 */
export const HometownShareCard = forwardRef<HometownShareCardRef, HometownShareCardProps>(
  function HometownShareCard({ model, format }, ref) {
    const isStatus = format === "status";

    return (
      <View
        ref={ref}
        collapsable={false}
        style={[styles.card, isStatus ? styles.cardStatus : styles.cardGroup]}
      >
        <View pointerEvents="none" style={styles.ringOuter} />
        <View pointerEvents="none" style={styles.ringInner} />
        <View pointerEvents="none" style={styles.accentOrb} />

        <View style={styles.topRow}>
          <View style={styles.corridorPill}>
            <Image
              source={require("@/assets/images/splash-icon.png")}
              style={styles.corridorLogo}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <Text style={styles.corridorPillText}>SECOND HOME · GUJARAT ⇄ SAN ANTONIO</Text>
          </View>
        </View>

        <View style={[styles.centerBlock, isStatus && styles.centerBlockStatus]}>
          {model.countLabel ? (
            <View style={styles.countBadge}>
              <Text style={[styles.countValue, isStatus && styles.countValueStatus]}>
                {model.countLabel}
              </Text>
              <Text style={styles.countCaption}>
                {model.countLabel === "1" ? "HOUSEHOLD" : "HOUSEHOLDS"}
              </Text>
            </View>
          ) : (
            <View style={styles.iconBadge}>
              <Ionicons name="people" size={28} color="#FFECE0" />
            </View>
          )}

          <Text style={[styles.headline, isStatus && styles.headlineStatus]}>{model.headline}</Text>

          <Text style={styles.corridorSub}>{model.corridorLabel}</Text>

          <View style={styles.areaPill}>
            <Ionicons name="location" size={13} color={COLORS.secondaryTint} />
            <Text style={styles.areaPillText}>{model.areaBadge}</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <View style={styles.privacyPill}>
            <Ionicons name="shield-checkmark" size={13} color={COLORS.secondaryTint} />
            <Text style={styles.privacyText}>Fuzzed ~1 mi pins · Exact address private</Text>
          </View>
          <View style={styles.ctaRow}>
            <Text style={styles.ctaText}>Find neighbors from your hometown</Text>
            <Text style={styles.ctaDomain}>{model.displayUrl}</Text>
          </View>
        </View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  card: {
    width: "100%",
    backgroundColor: COLORS.ink,
    borderRadius: 28,
    padding: 22,
    justifyContent: "space-between",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.inkSecondary,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  cardGroup: {
    maxWidth: 340,
    aspectRatio: 4 / 5,
  },
  cardStatus: {
    maxWidth: 270,
    aspectRatio: 9 / 16,
    paddingVertical: 26,
    paddingHorizontal: 20,
  },
  ringOuter: {
    position: "absolute",
    top: -70,
    right: -70,
    width: 240,
    height: 240,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: "rgba(217, 130, 43, 0.24)",
  },
  ringInner: {
    position: "absolute",
    top: -35,
    right: -35,
    width: 170,
    height: 170,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: "rgba(184, 74, 39, 0.28)",
  },
  accentOrb: {
    position: "absolute",
    bottom: -90,
    left: -80,
    width: 220,
    height: 220,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(50, 104, 90, 0.24)",
  },
  topRow: {
    alignItems: "flex-start",
  },
  corridorPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(58, 45, 42, 0.9)",
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "rgba(255, 236, 224, 0.2)",
  },
  corridorLogo: {
    width: 20,
    height: 20,
    flexShrink: 0,
  },
  corridorPillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.7,
    color: "#FFECE0",
  },
  centerBlock: {
    gap: 12,
    alignItems: "flex-start",
    paddingVertical: 8,
  },
  centerBlockStatus: {
    gap: 14,
  },
  countBadge: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    backgroundColor: "rgba(217, 130, 43, 0.2)",
    borderRadius: RADII.xl,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "rgba(217, 130, 43, 0.45)",
  },
  countValue: {
    fontFamily: FONTS.serifBold,
    fontSize: 34,
    color: "#F0C999",
    lineHeight: 40,
  },
  countValueStatus: {
    fontSize: 40,
    lineHeight: 46,
  },
  countCaption: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    color: "#FFECE0",
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: RADII.xl,
    backgroundColor: "rgba(217, 130, 43, 0.2)",
    borderWidth: 1,
    borderColor: "rgba(217, 130, 43, 0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  headline: {
    fontFamily: FONTS.serifBold,
    fontSize: 22,
    color: COLORS.white,
    lineHeight: 29,
  },
  headlineStatus: {
    fontSize: 23,
    lineHeight: 31,
  },
  corridorSub: {
    fontSize: 13,
    fontWeight: "600",
    color: "#EBD5D0",
  },
  areaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(50, 104, 90, 0.30)",
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "rgba(181, 238, 221, 0.35)",
  },
  areaPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.secondaryTint,
  },
  footer: {
    gap: 10,
  },
  privacyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: "rgba(36, 25, 22, 0.78)",
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "rgba(222, 192, 184, 0.28)",
  },
  privacyText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#EBD5D0",
  },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(222, 192, 184, 0.22)",
    paddingTop: 10,
  },
  ctaText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#DEC0B8",
    flexShrink: 1,
  },
  ctaDomain: {
    fontSize: 12,
    fontWeight: "800",
    color: "#FFB59F",
  },
});
