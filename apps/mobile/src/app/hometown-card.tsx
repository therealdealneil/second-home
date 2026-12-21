import { Ionicons } from "@expo/vector-icons";
import { buildHometownCardModel, type HometownCardFormat } from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { AppBottomSheet } from "@/components/AppBottomSheet";
import { SheetScrollView } from "@/components/SheetScrollView";
import { HometownShareCard, type HometownShareCardRef } from "@/components/share/HometownShareCard";
import { shareHometownCardImage, shareHometownCardText } from "@/lib/hometownCardShare";
import { dismissOrReturnHome } from "@/lib/navigation";
import { useAppFlow } from "@/state/AppFlowContext";

export default function HometownCardSheet() {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const {
    state,
    isHydrated,
    authSession,
    liveHouseholds,
    myHousehold,
    isLoadingDiscovery,
    discoveryError,
    refreshLiveDiscovery,
  } = useAppFlow();
  const cardRef = useRef<HometownShareCardRef | null>(null);
  const [format, setFormat] = useState<HometownCardFormat>("group");
  const [busyAction, setBusyAction] = useState<"image" | "text" | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const visibleHouseholdCount = useMemo(() => {
    const blocked = new Set(state.blockedHouseholdIds);
    return liveHouseholds.filter((h) => !blocked.has(h.householdId)).length;
  }, [liveHouseholds, state.blockedHouseholdIds]);

  const model = useMemo(
    () =>
      buildHometownCardModel({
        origin: state.selectedOrigin,
        originMode: state.filters.originMode,
        householdCount: visibleHouseholdCount,
        neighborhoodLabel:
          state.confirmedNeighborhood?.label ?? myHousehold?.neighborhoodName ?? null,
        radiusMiles: state.filters.radiusMiles,
      }),
    [
      state.selectedOrigin,
      state.filters.originMode,
      state.filters.radiusMiles,
      state.confirmedNeighborhood?.label,
      myHousehold?.neighborhoodName,
      visibleHouseholdCount,
    ],
  );

  useEffect(() => {
    if (errorMessage) {
      AccessibilityInfo.announceForAccessibility(errorMessage);
    }
  }, [errorMessage]);

  useEffect(() => {
    if (statusNotice) {
      AccessibilityInfo.announceForAccessibility(statusNotice);
    }
  }, [statusNotice]);

  if (!isHydrated) {
    return null;
  }

  if (!authSession?.user) {
    return <Redirect href="/" />;
  }

  const isBusy = busyAction !== null;
  const isDiscoveryPending = isLoadingDiscovery || Boolean(discoveryError);
  const shareDisabled = isBusy || isDiscoveryPending;

  const cardWidth = format === "status" ? 270 : 340;
  const cardHeight = format === "status" ? 480 : 425;
  const maxPreviewHeight = Math.min(Math.max(220, Math.round(windowHeight * 0.36)), 300);
  const maxPreviewWidth = Math.max(120, Math.min(windowWidth - 72, 340));
  const previewScale = Math.max(
    0.25,
    Math.min(1, maxPreviewHeight / cardHeight, maxPreviewWidth / cardWidth),
  );
  const scaledWidth = Math.round(cardWidth * previewScale);
  const scaledHeight = Math.round(cardHeight * previewScale);

  async function handleShareImage() {
    if (isBusy) return;
    setErrorMessage(null);
    setStatusNotice(null);
    setBusyAction("image");
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      const result = await shareHometownCardImage(cardRef, model);
      setStatusNotice(result.message);
      if (result.status !== "unavailable") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to generate share card image right now.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShareWhatsappText() {
    if (isBusy) return;
    setErrorMessage(null);
    setStatusNotice(null);
    setBusyAction("text");
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const result = await shareHometownCardText(model);
      if (result.status !== "unavailable") {
        setStatusNotice(result.message);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to open WhatsApp share right now.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <AppBottomSheet snapPoints={["85%", "95%"]}>
      <SheetScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        bottomPadding={16}
      >
        <View style={styles.headerRow}>
          <Text style={styles.title}>Share Hometown Card</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={8}
            style={[styles.closeIconBtn, isBusy && styles.buttonDisabled]}
            disabled={isBusy}
            onPress={() => dismissOrReturnHome(router)}
          >
            <Ionicons name="close" size={20} color="#475569" />
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          Aggregate household counts only—exact address and phone stay private.
        </Text>

        <View style={styles.formatRow} accessibilityRole="tablist">
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: format === "group" }}
            disabled={isBusy}
            style={[styles.formatPill, format === "group" && styles.formatPillActive]}
            onPress={() => {
              void Haptics.selectionAsync();
              setFormat("group");
            }}
          >
            <Ionicons
              name="chatbubbles-outline"
              size={15}
              color={format === "group" ? "#FFFFFF" : "#0F172A"}
            />
            <Text style={[styles.formatText, format === "group" && styles.formatTextActive]}>
              WhatsApp Group (4:5)
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: format === "status" }}
            disabled={isBusy}
            style={[styles.formatPill, format === "status" && styles.formatPillActive]}
            onPress={() => {
              void Haptics.selectionAsync();
              setFormat("status");
            }}
          >
            <Ionicons
              name="phone-portrait-outline"
              size={15}
              color={format === "status" ? "#FFFFFF" : "#0F172A"}
            />
            <Text style={[styles.formatText, format === "status" && styles.formatTextActive]}>
              WhatsApp Status (9:16)
            </Text>
          </Pressable>
        </View>

        <View style={styles.previewStage}>
          <View
            style={{
              width: scaledWidth,
              height: scaledHeight,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: cardWidth,
                height: cardHeight,
                transform: [{ scale: previewScale }],
              }}
            >
              <HometownShareCard ref={cardRef} model={model} format={format} />
            </View>
          </View>
        </View>

        {isLoadingDiscovery ? (
          <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color="#0F766E" />
            <Text style={styles.noticeText}>
              Updating household count for your current filters...
            </Text>
          </View>
        ) : null}

        {discoveryError ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="assertive">
            <Ionicons name="warning" size={16} color="#B91C1C" />
            <Text style={styles.errorText}>{discoveryError}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading household count"
              onPress={() => void refreshLiveDiscovery()}
            >
              <Text style={styles.retryLink}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {statusNotice ? (
          <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={16} color="#0F766E" />
            <Text style={styles.noticeText}>{statusNotice}</Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="assertive">
            <Ionicons name="warning" size={16} color="#B91C1C" />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          <Pressable
            accessibilityRole="button"
            style={[styles.primaryButton, shareDisabled && styles.buttonDisabled]}
            disabled={shareDisabled}
            onPress={() => void handleShareImage()}
          >
            {busyAction === "image" ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="image-outline" size={18} color="#FFFFFF" />
            )}
            <Text
              style={styles.primaryButtonText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              Share Image
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            style={[styles.whatsappButton, shareDisabled && styles.buttonDisabled]}
            disabled={shareDisabled}
            onPress={() => void handleShareWhatsappText()}
          >
            {busyAction === "text" ? (
              <ActivityIndicator size="small" color="#15803D" />
            ) : (
              <Ionicons name="logo-whatsapp" size={18} color="#15803D" />
            )}
            <Text
              style={styles.whatsappButtonText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              WhatsApp Link
            </Text>
          </Pressable>
        </View>
      </SheetScrollView>
    </AppBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  closeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: "700",
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 17,
    color: "#475569",
  },
  formatRow: {
    flexDirection: "row",
    gap: 8,
  },
  formatPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  formatPillActive: {
    backgroundColor: "#0F766E",
    borderColor: "#0F766E",
  },
  formatText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
  },
  formatTextActive: {
    color: "#FFFFFF",
  },
  previewStage: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 20,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F0FDFA",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#99F6E4",
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#115E59",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  retryLink: {
    fontSize: 12,
    fontWeight: "700",
    color: "#991B1B",
    textDecorationLine: "underline",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#0F766E",
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  whatsappButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#DCFCE7",
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#86EFAC",
  },
  whatsappButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#15803D",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
