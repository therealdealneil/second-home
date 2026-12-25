import { Ionicons } from "@expo/vector-icons";
import {
  AGE_BRACKET_LABELS,
  CONNECTION_RELATIONSHIP_LABELS,
  LIFE_STAGE_LABELS,
  PROFESSION_FIELD_LABELS,
  YEARS_IN_METRO_BADGE_LABELS,
  getVouchEligibility,
  type LiveConnectionRecord,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { Redirect, useRouter } from "expo-router";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { AppBottomSheet, useAppBottomSheetClose } from "@/components/AppBottomSheet";
import { MemberAvatar } from "@/components/MemberAvatar";
import { SheetScrollView } from "@/components/SheetScrollView";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { useAppFlow } from "@/state/AppFlowContext";

export type ConnectionsHubTab = "connected" | "requests" | "sent";
type ConnectedFilter = "all" | "known_friend" | "neighbor_intro";

type ConnectionsHubSheetProps = {
  initialTab?: ConnectionsHubTab;
};

function confirmWithdrawDialog(name: string, onConfirm: () => void) {
  const title = `Withdraw request to ${name}?`;
  const message = "They will no longer see your pending request in their inbox.";
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: "Keep", style: "cancel" },
    { text: "Withdraw", style: "destructive", onPress: onConfirm },
  ]);
}

function formatShortHometown(name: string): string {
  return name.replace(/, Gujarat$/, "");
}

export function ConnectionsHubSheet({ initialTab }: ConnectionsHubSheetProps) {
  const { state, isHydrated } = useAppFlow();

  if (!isHydrated) {
    return null;
  }

  if (!state.isAuthenticated) {
    return <Redirect href="/" />;
  }

  return (
    <AppBottomSheet snapPoints={["70%", "92%"]}>
      <ConnectionsHubSheetBody initialTab={initialTab} />
    </AppBottomSheet>
  );
}

function ConnectionsHubSheetBody({ initialTab }: ConnectionsHubSheetProps) {
  const router = useRouter();
  const closeSheet = useAppBottomSheetClose();
  const { isOffline } = useNetworkStatus();
  const {
    state,
    myProfile,
    acceptedConnections,
    incomingPendingRequests,
    outgoingPendingRequests,
    liveHouseholds,
    liveConnectionsByUserId,
    vouchClockMs,
    respondToConnectionRequest,
    withdrawConnectionRequest,
    getWhatsappHandoffLink,
    vouchMember,
    refreshLiveConnections,
    updateFilters,
    requestMapFocus,
  } = useAppFlow();

  const [defaultTab] = useState<ConnectionsHubTab>(
    () => initialTab ?? (incomingPendingRequests.length > 0 ? "requests" : "connected"),
  );
  const [tabOverride, setTabOverride] = useState<{
    forInitialTab: ConnectionsHubTab | undefined;
    tab: ConnectionsHubTab;
  } | null>(null);
  const selectedTab: ConnectionsHubTab =
    tabOverride && tabOverride.forInitialTab === initialTab
      ? tabOverride.tab
      : (initialTab ?? defaultTab);
  const [connectedFilter, setConnectedFilter] = useState<ConnectedFilter>("all");
  const [busyCounts, setBusyCounts] = useState<Record<string, number>>({});
  const busyKeysRef = useRef<Set<string>>(new Set());
  const isRefreshingRef = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [recentlyAcceptedIds, setRecentlyAcceptedIds] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasKnownFriends = acceptedConnections.some((c) => c.relationshipType === "known_friend");
  const effectiveConnectedFilter: ConnectedFilter = hasKnownFriends ? connectedFilter : "all";
  const filteredConnected = acceptedConnections.filter((conn) =>
    effectiveConnectedFilter === "all" ? true : conn.relationshipType === effectiveConnectedFilter,
  );
  const distinctHometownCount = new Set(
    acceptedConnections.map((conn) => conn.counterpartHometownDistrict),
  ).size;

  const recentlyAccepted = recentlyAcceptedIds
    .map((userId) => liveConnectionsByUserId[userId])
    .filter((conn): conn is LiveConnectionRecord => conn?.status === "accepted");

  function beginBusy(key: string): boolean {
    if (busyKeysRef.current.has(key)) {
      return false;
    }
    busyKeysRef.current.add(key);
    setBusyCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    return true;
  }

  function endBusy(key: string) {
    busyKeysRef.current.delete(key);
    setBusyCounts((prev) => {
      const nextCount = (prev[key] ?? 0) - 1;
      if (nextCount > 0) {
        return { ...prev, [key]: nextCount };
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function openHouseholdDrawer(householdId: string) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: "/household/[id]", params: { id: householdId } });
  }

  async function handleRefresh() {
    if (isRefreshingRef.current) {
      return;
    }
    if (isOffline) {
      setErrorMessage("You're offline. Reconnect to refresh your connections.");
      return;
    }
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      await refreshLiveConnections({ throwOnError: true });
    } catch (err) {
      setErrorMessage(
        isOffline
          ? "You're offline. Reconnect to refresh your connections."
          : err instanceof Error
            ? err.message
            : "Unable to refresh connections.",
      );
    } finally {
      isRefreshingRef.current = false;
      setIsRefreshing(false);
    }
  }

  async function handleRespond(req: LiveConnectionRecord, action: "accept" | "decline") {
    if (!beginBusy(req.connectionId)) {
      return;
    }
    setErrorMessage(null);
    try {
      await respondToConnectionRequest({
        connectionId: req.connectionId,
        userId: req.counterpartUserId,
        action,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (action === "accept") {
        setRecentlyAcceptedIds((prev) =>
          prev.includes(req.counterpartUserId) ? prev : [...prev, req.counterpartUserId],
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to update request.");
    } finally {
      endBusy(req.connectionId);
    }
  }

  function handleWithdraw(req: LiveConnectionRecord) {
    confirmWithdrawDialog(req.counterpartFirstName, () => {
      if (!beginBusy(req.connectionId)) {
        return;
      }
      setErrorMessage(null);
      void withdrawConnectionRequest({
        connectionId: req.connectionId,
        userId: req.counterpartUserId,
      })
        .then(() => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        })
        .catch((err) => {
          setErrorMessage(err instanceof Error ? err.message : "Unable to withdraw request.");
        })
        .finally(() => {
          endBusy(req.connectionId);
        });
    });
  }

  async function handleOpenWhatsapp(conn: LiveConnectionRecord) {
    if (!beginBusy(conn.connectionId)) {
      return;
    }
    setErrorMessage(null);
    try {
      const url = await getWhatsappHandoffLink(conn.connectionId);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const opened = await openWhatsappUrl(url);
      if (!opened) {
        setErrorMessage(
          `WhatsApp is unavailable on this device. Handoff link verified for ${conn.counterpartFirstName}.`,
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to open WhatsApp handoff.");
    } finally {
      endBusy(conn.connectionId);
    }
  }

  async function handleVouch(conn: LiveConnectionRecord) {
    if (!beginBusy(conn.connectionId)) {
      return;
    }
    setErrorMessage(null);
    try {
      await vouchMember(conn.counterpartUserId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to vouch right now.");
    } finally {
      endBusy(conn.connectionId);
    }
  }

  function handleViewCircleOnMap() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    updateFilters({ connectionView: "my_circle" });
    closeSheet();
  }

  function handleLocate(conn: LiveConnectionRecord) {
    const isGujarat = state.mapRegion === "gujarat";
    const targetLat = isGujarat ? conn.counterpartHometownLat : conn.counterpartPublicLat;
    const targetLng = isGujarat ? conn.counterpartHometownLng : conn.counterpartPublicLng;
    if (conn.counterpartIsPaused || targetLat === null || targetLng === null) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (
      state.filters.connectionView === "new_neighbors" ||
      (state.filters.connectionView === "all" &&
        !liveHouseholds.some((h) => h.householdId === conn.counterpartHouseholdId))
    ) {
      updateFilters({ connectionView: "my_circle" });
    }
    requestMapFocus({
      center: { lat: targetLat, lng: targetLng },
      zoomLevel: isGujarat ? 10.6 : 12.6,
      region: state.mapRegion,
    });
    closeSheet();
  }

  return (
    <SheetScrollView
      style={styles.container}
        contentContainerStyle={styles.scrollContent}
        bottomPadding={20}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerTitleCol}>
            <Text style={styles.eyebrow}>YOUR SECOND HOME CIRCLE</Text>
            <Text style={styles.title}>Connections</Text>
          </View>
          <View style={styles.headerButtonsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh connections"
              style={styles.iconBtn}
              disabled={isRefreshing}
              onPress={() => void handleRefresh()}
            >
              {isRefreshing ? (
                <ActivityIndicator size="small" color="#0F172A" />
              ) : (
                <Ionicons name="refresh" size={18} color="#0F172A" />
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close connections"
              style={styles.iconBtn}
              onPress={closeSheet}
            >
              <Ionicons name="close" size={20} color="#475569" />
            </Pressable>
          </View>
        </View>

        <View style={styles.segmentBar}>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: selectedTab === "connected" }}
            style={[styles.segmentBtn, selectedTab === "connected" && styles.segmentBtnActive]}
            onPress={() => setTabOverride({ forInitialTab: initialTab, tab: "connected" })}
          >
            <Text
              style={[styles.segmentText, selectedTab === "connected" && styles.segmentTextActive]}
              numberOfLines={1}
            >
              Connected ({acceptedConnections.length})
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: selectedTab === "requests" }}
            style={[styles.segmentBtn, selectedTab === "requests" && styles.segmentBtnActive]}
            onPress={() => setTabOverride({ forInitialTab: initialTab, tab: "requests" })}
          >
            <View style={styles.segmentLabelRow}>
              <Text
                style={[styles.segmentText, selectedTab === "requests" && styles.segmentTextActive]}
                numberOfLines={1}
              >
                Requests ({incomingPendingRequests.length})
              </Text>
              {incomingPendingRequests.length > 0 ? <View style={styles.segmentDot} /> : null}
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: selectedTab === "sent" }}
            style={[styles.segmentBtn, selectedTab === "sent" && styles.segmentBtnActive]}
            onPress={() => setTabOverride({ forInitialTab: initialTab, tab: "sent" })}
          >
            <Text
              style={[styles.segmentText, selectedTab === "sent" && styles.segmentTextActive]}
              numberOfLines={1}
            >
              Sent ({outgoingPendingRequests.length})
            </Text>
          </Pressable>
        </View>

        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {selectedTab === "connected" ? (
          <>
            {acceptedConnections.length > 0 ? (
              <View style={styles.summaryCard}>
                <View style={styles.summaryTextCol}>
                  <Text style={styles.summaryTitle}>
                    {acceptedConnections.length} connection
                    {acceptedConnections.length !== 1 ? "s" : ""} across {distinctHometownCount}{" "}
                    Gujarat hometown{distinctHometownCount !== 1 ? "s" : ""}
                  </Text>
                  <Text style={styles.summarySub}>
                    Jump straight to WhatsApp or see your circle across San Antonio &amp; Gujarat.
                  </Text>
                </View>
                <Pressable style={styles.viewMapBtn} onPress={handleViewCircleOnMap}>
                  <Ionicons name="map-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.viewMapBtnText}>View on Map</Text>
                </Pressable>
              </View>
            ) : null}

            {hasKnownFriends ? (
              <View style={styles.filterChipsRow}>
                {(
                  [
                    ["all", "All"],
                    ["known_friend", "Friends"],
                    ["neighbor_intro", "Neighbors"],
                  ] as const
                ).map(([key, label]) => {
                  const active = effectiveConnectedFilter === key;
                  return (
                    <Pressable
                      key={key}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                      onPress={() => setConnectedFilter(key)}
                    >
                      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {filteredConnected.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="people-outline" size={26} color="#64748B" />
                <Text style={styles.emptyTitle}>
                  {acceptedConnections.length === 0
                    ? "Your circle is just getting started"
                    : "No connections match this filter"}
                </Text>
                <Text style={styles.emptyBody}>
                  {acceptedConnections.length === 0
                    ? "Say hello to neighbors from Gujarat—or mark friends you already know—to build your San Antonio circle."
                    : "Try switching back to All to see everyone in your circle."}
                </Text>
              </View>
            ) : (
              filteredConnected.map((conn) => {
                const isBusy = (busyCounts[conn.connectionId] ?? 0) > 0;
                const isKnownFriend = conn.relationshipType === "known_friend";
                const hasVouched = state.vouchedUserIds.includes(conn.counterpartUserId);
                const vouchEligibility = getVouchEligibility(conn.respondedAt, vouchClockMs);
                const canLocate =
                  !conn.counterpartIsPaused &&
                  (state.mapRegion === "gujarat"
                    ? conn.counterpartHometownLat !== null && conn.counterpartHometownLng !== null
                    : conn.counterpartPublicLat !== null && conn.counterpartPublicLng !== null);

                return (
                  <View key={conn.connectionId} style={styles.card}>
                    <Pressable
                      style={styles.cardHeaderPress}
                      onPress={() => openHouseholdDrawer(conn.counterpartHouseholdId)}
                    >
                      <MemberAvatar
                        firstName={conn.counterpartFirstName}
                        avatarUrl={conn.counterpartAvatarUrl}
                        size={40}
                        backgroundColor={isKnownFriend ? "#4F46E5" : "#0F766E"}
                        textStyle={styles.avatarInitial}
                      />
                      <View style={styles.cardHeaderInfo}>
                        <View style={styles.nameRow}>
                          <Text style={styles.cardName}>{conn.counterpartFirstName}</Text>
                          {conn.counterpartIsVerifiedLocal ? (
                            <Ionicons name="shield-checkmark" size={14} color="#0F766E" />
                          ) : null}
                          <View
                            style={[
                              styles.relBadge,
                              isKnownFriend ? styles.relBadgeFriend : styles.relBadgeNeighbor,
                            ]}
                          >
                            <Text
                              style={[
                                styles.relBadgeText,
                                isKnownFriend
                                  ? styles.relBadgeTextFriend
                                  : styles.relBadgeTextNeighbor,
                              ]}
                            >
                              {CONNECTION_RELATIONSHIP_LABELS[conn.relationshipType]}
                            </Text>
                          </View>
                          {conn.counterpartIsPaused ? (
                            <View style={styles.pausedBadge}>
                              <Text style={styles.pausedBadgeText}>Pin Paused</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.cardOrigin}>
                          {formatShortHometown(conn.counterpartHometownName)}
                        </Text>
                        <Text style={styles.cardNeighborhood}>
                          {conn.counterpartNeighborhoodName
                            ? `Near ${conn.counterpartNeighborhoodName}`
                            : conn.counterpartHouseholdLabel || "San Antonio"}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                    </Pressable>

                    <View style={styles.connectedActionsRow}>
                      <Pressable
                        style={[styles.whatsappBtn, isBusy && styles.buttonDisabled]}
                        disabled={isBusy}
                        onPress={() => void handleOpenWhatsapp(conn)}
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                        )}
                        <Text style={styles.whatsappBtnText}>WhatsApp</Text>
                      </Pressable>

                      {canLocate ? (
                        <Pressable style={styles.locateBtn} onPress={() => handleLocate(conn)}>
                          <Ionicons name="locate-outline" size={16} color="#0F172A" />
                          <Text style={styles.locateBtnText}>Locate</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {hasVouched ? (
                      <View style={styles.vouchInlineDone}>
                        <Ionicons name="ribbon" size={14} color="#92400E" />
                        <Text style={styles.vouchInlineDoneText}>Vouched ✓</Text>
                      </View>
                    ) : vouchEligibility.eligible ? (
                      <View style={styles.vouchInlineReady}>
                        <Text style={styles.vouchReadyCopy}>
                          Vouch that {conn.counterpartFirstName} is from{" "}
                          {conn.counterpartHometownDistrict}
                        </Text>
                        <Pressable
                          style={[styles.vouchActionBtn, isBusy && styles.buttonDisabled]}
                          disabled={isBusy}
                          onPress={() => void handleVouch(conn)}
                        >
                          <Text style={styles.vouchActionBtnText}>Vouch</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.vouchInlineLocked}>
                        <Ionicons name="time-outline" size={13} color="#64748B" />
                        <Text style={styles.vouchLockedText}>
                          Vouch unlocks in{" "}
                          {vouchEligibility.remainingHours <= 1
                            ? "< 1h"
                            : `~${vouchEligibility.remainingHours}h`}{" "}
                          (48h after connecting)
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </>
        ) : null}

        {selectedTab === "requests" ? (
          <>
            {recentlyAccepted.map((conn) => (
              <View key={conn.connectionId} style={styles.acceptedCard}>
                <Text style={styles.acceptedTitle}>
                  {conn.relationshipType === "known_friend"
                    ? `Confirmed friend: ${conn.counterpartFirstName}!`
                    : `Connected with ${conn.counterpartFirstName}!`}
                </Text>
                <Text style={styles.acceptedSub}>
                  From {formatShortHometown(conn.counterpartHometownName)}
                </Text>
                <Pressable
                  style={[
                    styles.whatsappBtn,
                    (busyCounts[conn.connectionId] ?? 0) > 0 && styles.buttonDisabled,
                  ]}
                  disabled={(busyCounts[conn.connectionId] ?? 0) > 0}
                  onPress={() => void handleOpenWhatsapp(conn)}
                >
                  {(busyCounts[conn.connectionId] ?? 0) > 0 ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                  )}
                  <Text style={styles.whatsappBtnText}>
                    Message {conn.counterpartFirstName} on WhatsApp
                  </Text>
                </Pressable>
              </View>
            ))}

            {incomingPendingRequests.length === 0 && recentlyAccepted.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="mail-open-outline" size={26} color="#64748B" />
                <Text style={styles.emptyTitle}>No pending introductions</Text>
                <Text style={styles.emptyBody}>
                  When a neighbor from Gujarat says hello or a friend confirms you already know each
                  other, you can respond here.
                </Text>
              </View>
            ) : (
              incomingPendingRequests.map((req) => {
                const isBusy = (busyCounts[req.connectionId] ?? 0) > 0;
                const isKnownFriend = req.relationshipType === "known_friend";
                const note = req.icebreakerText.trim();
                const bioSnippet = req.counterpartBio?.trim() ?? "";
                const viewerInterests = myProfile?.interests ?? state.personalization.interests;
                const sharedInterests = req.counterpartInterests.filter((i) =>
                  viewerInterests.some((mine) => mine === i),
                );
                const visibleInterests = req.counterpartInterests.slice(0, 3);
                const hasMetaChips = Boolean(
                  req.counterpartYearsInMetro ||
                  req.counterpartProfessionField ||
                  req.counterpartAlmaMater,
                );
                const areaParts = [
                  req.counterpartNeighborhoodName
                    ? `Near ${req.counterpartNeighborhoodName}`
                    : null,
                  req.counterpartLifeStage ? LIFE_STAGE_LABELS[req.counterpartLifeStage] : null,
                ].filter(Boolean);
                return (
                  <View key={req.connectionId} style={styles.card}>
                    <Pressable
                      style={styles.cardHeaderPress}
                      onPress={() => openHouseholdDrawer(req.counterpartHouseholdId)}
                    >
                      <MemberAvatar
                        firstName={req.counterpartFirstName}
                        avatarUrl={req.counterpartAvatarUrl}
                        size={40}
                        backgroundColor={isKnownFriend ? "#4F46E5" : "#0F766E"}
                        textStyle={styles.avatarInitial}
                      />
                      <View style={styles.cardHeaderInfo}>
                        <View
                          style={[
                            styles.reqTypeBadge,
                            isKnownFriend ? styles.relBadgeFriend : styles.reqBadgeIntro,
                          ]}
                        >
                          <Text
                            style={[
                              styles.reqTypeBadgeText,
                              isKnownFriend ? styles.relBadgeTextFriend : styles.reqBadgeIntroText,
                            ]}
                          >
                            {isKnownFriend
                              ? "Says you already know each other"
                              : "New Neighbor Intro"}
                          </Text>
                        </View>
                        <View style={styles.nameRow}>
                          <Text style={styles.cardName}>{req.counterpartFirstName}</Text>
                          {req.counterpartAgeBracket ? (
                            <View style={styles.agePill}>
                              <Text style={styles.agePillText}>
                                {AGE_BRACKET_LABELS[req.counterpartAgeBracket]}
                              </Text>
                            </View>
                          ) : null}
                          {req.counterpartIsVerifiedLocal ? (
                            <Ionicons name="shield-checkmark" size={14} color="#0F766E" />
                          ) : null}
                        </View>
                        <Text style={styles.cardOrigin}>
                          {formatShortHometown(req.counterpartHometownName)}
                        </Text>
                        {areaParts.length > 0 ? (
                          <Text style={styles.cardNeighborhood}>{areaParts.join(" · ")}</Text>
                        ) : null}
                        {req.counterpartVouchCount > 0 || req.counterpartIsHometownVisitVerified ? (
                          <View style={styles.inlineTrustRow}>
                            {req.counterpartVouchCount > 0 ? (
                              <View style={styles.inlineTrustPill}>
                                <Ionicons name="ribbon" size={11} color="#B45309" />
                                <Text style={styles.inlineTrustText}>
                                  Vouched by {req.counterpartVouchCount}
                                </Text>
                              </View>
                            ) : null}
                            {req.counterpartIsHometownVisitVerified ? (
                              <View style={styles.inlineVisitPill}>
                                <Ionicons name="airplane" size={11} color="#0369A1" />
                                <Text style={styles.inlineVisitText}>Hometown Visit</Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                    </Pressable>
                    {hasMetaChips || visibleInterests.length > 0 ? (
                      <View style={styles.metaChipsRow}>
                        {req.counterpartYearsInMetro ? (
                          <View style={styles.metaChip}>
                            <Ionicons name="time-outline" size={11} color="#475569" />
                            <Text style={styles.metaChipText}>
                              {YEARS_IN_METRO_BADGE_LABELS[req.counterpartYearsInMetro]}
                            </Text>
                          </View>
                        ) : null}
                        {req.counterpartProfessionField ? (
                          <View style={styles.metaChip}>
                            <Ionicons name="briefcase-outline" size={11} color="#475569" />
                            <Text style={styles.metaChipText}>
                              {PROFESSION_FIELD_LABELS[req.counterpartProfessionField]}
                            </Text>
                          </View>
                        ) : null}
                        {req.counterpartAlmaMater ? (
                          <View style={styles.metaChip}>
                            <Ionicons name="school-outline" size={11} color="#475569" />
                            <Text style={styles.metaChipText} numberOfLines={1}>
                              {req.counterpartAlmaMater}
                            </Text>
                          </View>
                        ) : null}
                        {visibleInterests.map((interest) => {
                          const isShared = sharedInterests.includes(interest);
                          return (
                            <View
                              key={interest}
                              style={[styles.metaChip, isShared && styles.metaChipShared]}
                            >
                              <Text
                                style={[styles.metaChipText, isShared && styles.metaChipTextShared]}
                              >
                                {interest}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    ) : null}
                    {bioSnippet.length > 0 ? (
                      <Text style={styles.bioSnippet} numberOfLines={2}>
                        {bioSnippet}
                      </Text>
                    ) : null}
                    {note.length > 0 ? (
                      <Text style={styles.icebreakerText}>&ldquo;{note}&rdquo;</Text>
                    ) : null}
                    <View style={styles.actionsRow}>
                      <Pressable
                        style={[
                          isKnownFriend ? styles.confirmFriendBtn : styles.acceptBtn,
                          isBusy && styles.buttonDisabled,
                        ]}
                        disabled={isBusy}
                        onPress={() => void handleRespond(req, "accept")}
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.acceptBtnText}>
                            {isKnownFriend ? "Confirm Friend" : "Accept"}
                          </Text>
                        )}
                      </Pressable>
                      <Pressable
                        style={[styles.declineBtn, isBusy && styles.buttonDisabled]}
                        disabled={isBusy}
                        onPress={() => void handleRespond(req, "decline")}
                      >
                        <Text style={styles.declineBtnText}>Decline</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </>
        ) : null}

        {selectedTab === "sent" ? (
          <>
            {outgoingPendingRequests.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="paper-plane-outline" size={26} color="#64748B" />
                <Text style={styles.emptyTitle}>No sent requests waiting</Text>
                <Text style={styles.emptyBody}>
                  Introductions and friend confirmations you send will appear here until they
                  respond.
                </Text>
              </View>
            ) : (
              outgoingPendingRequests.map((req) => {
                const isBusy = (busyCounts[req.connectionId] ?? 0) > 0;
                const isKnownFriend = req.relationshipType === "known_friend";
                const note = req.icebreakerText.trim();
                return (
                  <View key={req.connectionId} style={styles.card}>
                    <Pressable
                      style={styles.cardHeaderPress}
                      onPress={() => openHouseholdDrawer(req.counterpartHouseholdId)}
                    >
                      <MemberAvatar
                        firstName={req.counterpartFirstName}
                        avatarUrl={req.counterpartAvatarUrl}
                        size={40}
                        backgroundColor={isKnownFriend ? "#4F46E5" : "#0F766E"}
                        textStyle={styles.avatarInitial}
                      />
                      <View style={styles.cardHeaderInfo}>
                        <View
                          style={[
                            styles.reqTypeBadge,
                            isKnownFriend ? styles.relBadgeFriend : styles.sentBadge,
                          ]}
                        >
                          <Text
                            style={[
                              styles.reqTypeBadgeText,
                              isKnownFriend ? styles.relBadgeTextFriend : styles.sentBadgeText,
                            ]}
                          >
                            {isKnownFriend ? "Friend Confirmation Sent" : "Introduction Sent"}
                          </Text>
                        </View>
                        <Text style={styles.cardName}>{req.counterpartFirstName}</Text>
                        <Text style={styles.cardOrigin}>
                          {formatShortHometown(req.counterpartHometownName)}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                    </Pressable>
                    {note.length > 0 ? (
                      <Text style={styles.icebreakerText}>&ldquo;{note}&rdquo;</Text>
                    ) : null}
                    <Pressable
                      style={[styles.withdrawBtn, isBusy && styles.buttonDisabled]}
                      disabled={isBusy}
                      onPress={() => handleWithdraw(req)}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#B91C1C" />
                      ) : (
                        <Text style={styles.withdrawBtnText}>Withdraw Request</Text>
                      )}
                    </Pressable>
                  </View>
                );
              })
            )}
          </>
        ) : null}

        <Pressable style={styles.closeBtn} onPress={closeSheet}>
          <Text style={styles.closeBtnText}>Close</Text>
        </Pressable>
      </SheetScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    padding: 20,
    gap: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerButtonsRow: {
    flexDirection: "row",
    gap: 8,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: "#0F766E",
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F172A",
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBar: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  segmentLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  segmentDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#0284C7",
  },
  segmentText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#475569",
  },
  segmentTextActive: {
    fontWeight: "700",
    color: "#0F172A",
  },
  errorBanner: {
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  summaryCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#F0FDFA",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: "#99F6E4",
  },
  summaryTextCol: {
    flex: 1,
    gap: 3,
  },
  summaryTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#115E59",
  },
  summarySub: {
    fontSize: 12,
    lineHeight: 16,
    color: "#0F766E",
  },
  viewMapBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#0F766E",
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  viewMapBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  filterChipsRow: {
    flexDirection: "row",
    gap: 8,
  },
  filterChip: {
    backgroundColor: "#F1F5F9",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: "#0F172A",
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },
  acceptedCard: {
    backgroundColor: "#F0FDF4",
    borderRadius: 16,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  acceptedTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#14532D",
  },
  acceptedSub: {
    fontSize: 13,
    color: "#15803D",
    fontWeight: "600",
  },
  emptyCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 24,
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    textAlign: "center",
  },
  emptyBody: {
    fontSize: 13,
    lineHeight: 19,
    color: "#475569",
    textAlign: "center",
  },
  card: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  cardHeaderPress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatarInitial: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  cardHeaderInfo: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  cardName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  relBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  relBadgeFriend: {
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  relBadgeNeighbor: {
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  relBadgeText: {
    fontSize: 10,
    fontWeight: "700",
  },
  relBadgeTextFriend: {
    color: "#4338CA",
  },
  relBadgeTextNeighbor: {
    color: "#15803D",
  },
  pausedBadge: {
    backgroundColor: "#FEF3C7",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  pausedBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#92400E",
  },
  reqTypeBadge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 2,
  },
  reqTypeBadgeText: {
    fontSize: 10,
    fontWeight: "700",
  },
  reqBadgeIntro: {
    backgroundColor: "#E0F2FE",
    borderWidth: 1,
    borderColor: "#BAE6FD",
  },
  reqBadgeIntroText: {
    color: "#0369A1",
  },
  sentBadge: {
    backgroundColor: "#E2E8F0",
  },
  sentBadgeText: {
    color: "#334155",
  },
  cardOrigin: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F766E",
  },
  cardNeighborhood: {
    fontSize: 12,
    color: "#64748B",
  },
  icebreakerText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#334155",
    fontStyle: "italic",
  },
  connectedActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  whatsappBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: "#16A34A",
    borderRadius: 12,
    paddingVertical: 10,
  },
  whatsappBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  locateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  locateBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F172A",
  },
  vouchInlineDone: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FEF3C7",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignSelf: "flex-start",
  },
  vouchInlineDoneText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#92400E",
  },
  vouchInlineReady: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFFBEB",
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  vouchReadyCopy: {
    flex: 1,
    fontSize: 12,
    color: "#92400E",
    fontWeight: "600",
  },
  vouchActionBtn: {
    backgroundColor: "#D97706",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  vouchActionBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  vouchInlineLocked: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  vouchLockedText: {
    fontSize: 12,
    color: "#64748B",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  acceptBtn: {
    flex: 1,
    backgroundColor: "#0F766E",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  confirmFriendBtn: {
    flex: 1,
    backgroundColor: "#4F46E5",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  acceptBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  declineBtn: {
    flex: 1,
    backgroundColor: "#E2E8F0",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  declineBtnText: {
    color: "#0F172A",
    fontSize: 14,
    fontWeight: "600",
  },
  withdrawBtn: {
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  withdrawBtnText: {
    color: "#B91C1C",
    fontSize: 13,
    fontWeight: "700",
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  closeBtn: {
    backgroundColor: "#F1F5F9",
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: "center",
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  agePill: {
    backgroundColor: "#E2E8F0",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  agePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  inlineTrustRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  inlineTrustPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#FEF3C7",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  inlineTrustText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#92400E",
  },
  inlineVisitPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#E0F2FE",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  inlineVisitText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#0369A1",
  },
  metaChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    maxWidth: "100%",
  },
  metaChipShared: {
    backgroundColor: "#CCFBF1",
    borderColor: "#5EEAD4",
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
  },
  metaChipTextShared: {
    color: "#0F766E",
  },
  bioSnippet: {
    fontSize: 13,
    lineHeight: 18,
    color: "#334155",
  },
});
