import { Ionicons } from "@expo/vector-icons";
import {
  COMMUNITY_PIN_CATEGORY_META,
  COMMUNITY_PIN_REPORT_REASON_OPTIONS,
  METERS_PER_MILE,
  type CommunityPinReportReason,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState, type ComponentProps } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { AppBottomSheet } from "@/components/AppBottomSheet";
import { SheetHeader } from "@/components/SheetHeader";
import { SheetScrollView } from "@/components/SheetScrollView";
import { dismissOrReturnHome } from "@/lib/navigation";
import { useAppFlow } from "@/state/AppFlowContext";
import { COLORS } from "@/theme/tokens";

export default function CommunityPinDetailSheet() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const pinId = Array.isArray(id) ? id[0] : id;

  const { communityPins, endorseCommunityPin, reportCommunityPin } = useAppFlow();
  const pin = useMemo(
    () => communityPins.find((item) => item.id === pinId) ?? null,
    [communityPins, pinId],
  );

  const [isEndorsing, setIsEndorsing] = useState(false);
  const [showReportPicker, setShowReportPicker] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const [reportedDone, setReportedDone] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!pin) {
    return (
      <AppBottomSheet snapPoints={["45%", "70%"]} dimFromIndex={1}>
        <SheetScrollView contentContainerStyle={styles.emptyWrap} bottomPadding={20}>
          <SheetHeader
            title="Spot unavailable"
            closeLabel="Close spot details"
            onClose={() => dismissOrReturnHome(router)}
          />
          <View style={styles.emptyContent}>
            <Ionicons name="location-outline" size={32} color={COLORS.subtle} />
            <Text style={styles.emptyBody}>
              This community spot may have been removed or is outside your current filter radius.
            </Text>
          </View>
        </SheetScrollView>
      </AppBottomSheet>
    );
  }

  const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
  const distanceMiles =
    typeof pin.distanceMeters === "number"
      ? `${(pin.distanceMeters / METERS_PER_MILE).toFixed(1)} mi away`
      : null;

  async function handleToggleEndorse() {
    if (!pin || isEndorsing) return;
    setErrorMessage(null);
    setIsEndorsing(true);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await endorseCommunityPin(pin.id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to update endorsement.");
    } finally {
      setIsEndorsing(false);
    }
  }

  async function handleOpenMaps() {
    if (!pin) return;
    const label = encodeURIComponent(pin.name);
    const url =
      Platform.OS === "ios"
        ? `https://maps.apple.com/?ll=${pin.lat},${pin.lng}&q=${label}`
        : `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Maps unavailable", "Could not open your maps app for this location.");
    }
  }

  async function handleReport(reasonCode: CommunityPinReportReason) {
    if (!pin || isReporting) return;
    setErrorMessage(null);
    setIsReporting(true);
    try {
      await reportCommunityPin({ pinId: pin.id, reasonCode });
      setReportedDone(true);
      setShowReportPicker(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to submit report.");
    } finally {
      setIsReporting(false);
    }
  }

  return (
    <AppBottomSheet snapPoints={["58%", "88%"]} dimFromIndex={1}>
      <SheetScrollView contentContainerStyle={styles.container} bottomPadding={20}>
        <SheetHeader
          title={pin.name}
          closeLabel="Close spot details"
          onClose={() => dismissOrReturnHome(router)}
          leftBadge={
            <View style={[styles.categoryBadge, { backgroundColor: meta.color }]}>
              <Ionicons
                name={meta.ionicon as ComponentProps<typeof Ionicons>["name"]}
                size={13}
                color="#FFFFFF"
              />
              <Text style={styles.categoryBadgeText}>{meta.label}</Text>
            </View>
          }
        />

        <Text style={styles.subtitle}>
          {pin.neighborhoodName}
          {distanceMiles ? ` · ${distanceMiles}` : ""}
        </Text>
        {pin.addressLine ? <Text style={styles.address}>{pin.addressLine}</Text> : null}

        <View style={styles.noteCard}>
          <Text style={styles.noteLabel}>NEIGHBOR TIP</Text>
          <Text style={styles.noteText}>{pin.notes}</Text>
          {pin.createdByFirstName ? (
            <View style={styles.contributorRow}>
              <Text style={styles.contributorText}>Pinned by {pin.createdByFirstName}</Text>
              {pin.createdByVerifiedLocal ? (
                <View style={styles.verifiedBadge}>
                  <Ionicons name="shield-checkmark" size={12} color={COLORS.secondary} />
                  <Text style={styles.verifiedBadgeText}>Verified Local</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

        <View style={styles.actionsRow}>
          <Pressable
            style={[styles.endorseBtn, pin.viewerHasEndorsed && styles.endorseBtnActive]}
            onPress={() => void handleToggleEndorse()}
            disabled={isEndorsing}
          >
            {isEndorsing ? (
              <ActivityIndicator
                size="small"
                color={pin.viewerHasEndorsed ? "#FFFFFF" : COLORS.secondary}
              />
            ) : (
              <Ionicons
                name={pin.viewerHasEndorsed ? "thumbs-up" : "thumbs-up-outline"}
                size={16}
                color={pin.viewerHasEndorsed ? "#FFFFFF" : COLORS.secondary}
              />
            )}
            <Text
              style={[styles.endorseBtnText, pin.viewerHasEndorsed && styles.endorseBtnTextActive]}
            >
              Trusted by {pin.endorsementCount}{" "}
              {pin.endorsementCount === 1 ? "neighbor" : "neighbors"}
            </Text>
          </Pressable>

          <Pressable style={styles.mapsBtn} onPress={() => void handleOpenMaps()}>
            <Ionicons name="navigate-outline" size={16} color={COLORS.ink} />
            <Text style={styles.mapsBtnText}>Open in Maps</Text>
          </Pressable>
        </View>

        <View style={styles.reportSection}>
          {reportedDone ? (
            <Text style={styles.reportedConfirmation}>
              Thanks — your report has been recorded for community review.
            </Text>
          ) : (
            <>
              <Pressable
                style={styles.reportTrigger}
                onPress={() => setShowReportPicker((prev) => !prev)}
              >
                <Ionicons name="flag-outline" size={14} color={COLORS.subtle} />
                <Text style={styles.reportTriggerText}>
                  {showReportPicker ? "Cancel report" : "Report outdated or wrong spot"}
                </Text>
              </Pressable>

              {showReportPicker ? (
                <View style={styles.reportList}>
                  {isReporting ? (
                    <View style={styles.reportingBanner}>
                      <ActivityIndicator size="small" color={COLORS.secondary} />
                      <Text style={styles.reportingText}>Submitting report...</Text>
                    </View>
                  ) : null}
                  {COMMUNITY_PIN_REPORT_REASON_OPTIONS.map((opt) => (
                    <Pressable
                      key={opt.code}
                      style={[styles.reportOption, isReporting && styles.reportOptionDisabled]}
                      onPress={() => void handleReport(opt.code)}
                      disabled={isReporting}
                    >
                      <Text style={styles.reportOptionText}>{opt.label}</Text>
                      <Ionicons name="chevron-forward" size={16} color={COLORS.placeholder} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </View>
      </SheetScrollView>
    </AppBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    gap: 12,
  },
  emptyWrap: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 16,
  },
  emptyContent: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 20,
    gap: 10,
  },
  emptyBody: {
    fontSize: 14,
    color: COLORS.subtle,
    textAlign: "center",
  },
  categoryBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  categoryBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.muted,
  },
  address: {
    fontSize: 13,
    color: COLORS.subtle,
  },
  noteCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.secondaryTint,
    backgroundColor: COLORS.secondaryBg,
    padding: 14,
    gap: 8,
  },
  noteLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.7,
    color: COLORS.secondary,
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  contributorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  contributorText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.muted,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: COLORS.secondaryTint,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  verifiedBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.secondary,
  },
  errorText: {
    fontSize: 13,
    color: COLORS.danger,
    fontWeight: "600",
  },
  actionsRow: {
    gap: 10,
    marginTop: 4,
  },
  endorseBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: COLORS.secondary,
    backgroundColor: "#FFFFFF",
    paddingVertical: 13,
  },
  endorseBtnActive: {
    backgroundColor: COLORS.secondary,
  },
  endorseBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.secondary,
  },
  endorseBtnTextActive: {
    color: "#FFFFFF",
  },
  mapsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceAlt,
    paddingVertical: 12,
  },
  mapsBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.ink,
  },
  reportSection: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 12,
  },
  reportTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  reportTriggerText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.subtle,
  },
  reportList: {
    marginTop: 10,
    gap: 8,
  },
  reportOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  reportOptionDisabled: {
    opacity: 0.5,
  },
  reportingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  reportingText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.secondary,
  },
  reportOptionText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
  reportedConfirmation: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.secondary,
  },
});
