import { Ionicons } from "@expo/vector-icons";
import type { HometownCardFormat, HometownCardModel } from "@second-home/shared";
import { forwardRef, type ComponentRef } from "react";
import { StyleSheet, Text, View } from "react-native";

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
            <Ionicons name="compass" size={13} color="#FDE68A" />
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
              <Ionicons name="people" size={28} color="#FDE68A" />
            </View>
          )}

          <Text style={[styles.headline, isStatus && styles.headlineStatus]}>{model.headline}</Text>

          <Text style={styles.corridorSub}>{model.corridorLabel}</Text>

          <View style={styles.areaPill}>
            <Ionicons name="location" size={13} color="#5EEAD4" />
            <Text style={styles.areaPillText}>{model.areaBadge}</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <View style={styles.privacyPill}>
            <Ionicons name="shield-checkmark" size={13} color="#99F6E4" />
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
    backgroundColor: "#0F172A",
    borderRadius: 28,
    padding: 22,
    justifyContent: "space-between",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#1E293B",
    shadowColor: "#0F172A",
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
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "rgba(245, 158, 11, 0.22)",
  },
  ringInner: {
    position: "absolute",
    top: -35,
    right: -35,
    width: 170,
    height: 170,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(20, 184, 166, 0.26)",
  },
  accentOrb: {
    position: "absolute",
    bottom: -90,
    left: -80,
    width: 220,
    height: 220,
    borderRadius: 999,
    backgroundColor: "rgba(15, 118, 110, 0.18)",
  },
  topRow: {
    alignItems: "flex-start",
  },
  corridorPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(30, 41, 59, 0.9)",
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "rgba(253, 230, 138, 0.25)",
  },
  corridorPillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.7,
    color: "#FDE68A",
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
    backgroundColor: "rgba(245, 158, 11, 0.16)",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.4)",
  },
  countValue: {
    fontSize: 34,
    fontWeight: "800",
    color: "#FBBF24",
    lineHeight: 38,
  },
  countValueStatus: {
    fontSize: 40,
    lineHeight: 44,
  },
  countCaption: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    color: "#FDE68A",
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: "rgba(245, 158, 11, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  headline: {
    fontSize: 22,
    fontWeight: "800",
    color: "#FFFFFF",
    lineHeight: 28,
  },
  headlineStatus: {
    fontSize: 23,
    lineHeight: 30,
  },
  corridorSub: {
    fontSize: 13,
    fontWeight: "600",
    color: "#CBD5E1",
  },
  areaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(15, 118, 110, 0.28)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "rgba(94, 234, 212, 0.35)",
  },
  areaPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#CCFBF1",
  },
  footer: {
    gap: 10,
  },
  privacyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.28)",
  },
  privacyText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#CBD5E1",
  },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(148, 163, 184, 0.22)",
    paddingTop: 10,
  },
  ctaText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#94A3B8",
    flexShrink: 1,
  },
  ctaDomain: {
    fontSize: 12,
    fontWeight: "800",
    color: "#5EEAD4",
  },
});
