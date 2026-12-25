import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  AGE_BRACKET_LABELS,
  ICEBREAKER_MAX_LENGTH,
  LIFE_STAGE_LABELS,
  METERS_PER_MILE,
  PROFESSION_FIELD_LABELS,
  REPORT_REASON_OPTIONS,
  YEARS_IN_METRO_BADGE_LABELS,
  buildIcebreakerPresets,
  buildKnownFriendPresets,
  getVouchEligibility,
  haversineDistanceMeters,
  parseHouseholdIdParam,
  validateIcebreaker,
  validateKnownFriendNote,
  type ConnectionRelationshipType,
  type PublicHouseholdMember,
  type ReportReasonCode,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState, useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { AppBottomSheet } from "@/components/AppBottomSheet";
import { MemberAvatar } from "@/components/MemberAvatar";
import { SheetScrollView, useSheetBottomPadding } from "@/components/SheetScrollView";
import { fetchLiveMatchingHouseholds } from "@/lib/api";
import { dismissOrReturnHome } from "@/lib/navigation";
import { getSupabaseClient } from "@/lib/supabase";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { useAppFlow } from "@/state/AppFlowContext";

type ComposerSelection = {
  memberId: string;
  mode: ConnectionRelationshipType;
};

export default function HouseholdDrawerSheet() {
  const router = useRouter();
  const bottomPadding = useSheetBottomPadding(20);
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const {
    state,
    isHydrated,
    myProfile,
    liveHouseholds,
    connectedHouseholds,
    isLoadingDiscovery,
    isLoadingConnections,
    liveConnectionsByUserId,
    vouchClockMs,
    sendConnectionRequest,
    withdrawConnectionRequest,
    respondToConnectionRequest,
    getWhatsappHandoffLink,
    vouchMember,
    blockHousehold,
    reportMember,
  } = useAppFlow();

  const isLiveMode = Boolean(getSupabaseClient());
  const householdId = parseHouseholdIdParam(params.id);
  const liveMatch = householdId
    ? liveHouseholds.find((h) => h.householdId === householdId)
    : undefined;
  const connectedFallback =
    !liveMatch && householdId
      ? connectedHouseholds.find((h) => h.householdId === householdId)
      : undefined;
  const [resolvedFallback, setResolvedFallback] = useState<{
    householdId: string;
    household: (typeof liveHouseholds)[number] | null;
  } | null>(null);
  const [fallbackError, setFallbackError] = useState<{
    householdId: string;
    message: string;
  } | null>(null);
  const [loadingFallbackForId, setLoadingFallbackForId] = useState<string | null>(null);
  const isLoadingFallback = householdId !== null && loadingFallbackForId === householdId;

  const isBlocked = Boolean(householdId && state.blockedHouseholdIds.includes(householdId));
  const hasFallbackError = Boolean(householdId && fallbackError?.householdId === householdId);
  const shouldFetchFallback = Boolean(
    isHydrated &&
    state.isAuthenticated &&
    isLiveMode &&
    householdId &&
    !liveMatch &&
    !connectedFallback &&
    !isBlocked &&
    !isLoadingDiscovery &&
    !isLoadingConnections &&
    state.confirmedNeighborhood &&
    resolvedFallback?.householdId !== householdId &&
    !hasFallbackError,
  );

  useEffect(() => {
    if (!shouldFetchFallback || !householdId || !state.confirmedNeighborhood) {
      return;
    }
    let cancelled = false;
    const center = state.confirmedNeighborhood.fuzzedCenter;
    void Promise.resolve().then(async () => {
      if (cancelled) {
        return;
      }
      setLoadingFallbackForId(householdId);
      try {
        // Re-query through the authorized map-query Edge Function with unfiltered max-clamped
        // bounds so unconnected households excluded by active discovery filters still resolve safely.
        const allNearby = await fetchLiveMatchingHouseholds({
          center,
          selectedOrigin: null,
          filters: {
            originMode: "all_gujarat",
            radiusMiles: 25,
            ageBrackets: [],
            lifeStages: [],
            connectionView: "all",
          },
        });
        if (!cancelled) {
          const match = allNearby.find((h) => h.householdId === householdId) ?? null;
          setFallbackError(null);
          setResolvedFallback({ householdId, household: match });
        }
      } catch (err) {
        if (!cancelled) {
          setFallbackError({
            householdId,
            message: err instanceof Error ? err.message : "Unable to load household right now.",
          });
        }
      } finally {
        setLoadingFallbackForId((prev) => (prev === householdId ? null : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [householdId, shouldFetchFallback, state.confirmedNeighborhood]);

  const fallbackMatch =
    resolvedFallback?.householdId === householdId ? resolvedFallback.household : null;
  const household = liveMatch
    ? {
        ...liveMatch,
        hasActivePin: true,
        publicLat: liveMatch.publicLat as number | null,
        publicLng: liveMatch.publicLng as number | null,
      }
    : connectedFallback
      ? connectedFallback
      : fallbackMatch
        ? {
            ...fallbackMatch,
            hasActivePin: true,
            publicLat: fallbackMatch.publicLat as number | null,
            publicLng: fallbackMatch.publicLng as number | null,
          }
        : undefined;

  const [composer, setComposer] = useState<ComposerSelection | null>(null);
  const composerRef = useRef<ComposerSelection | null>(null);
  const [icebreakerDraft, setIcebreakerDraft] = useState("");
  const [icebreakerError, setIcebreakerError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyMemberCounts, setBusyMemberCounts] = useState<Record<string, number>>({});
  const busyMembersRef = useRef<Set<string>>(new Set());
  const isBlockingRef = useRef(false);
  const [whatsappFallbackNotice, setWhatsappFallbackNotice] = useState<string | null>(null);
  const [reportTargetId, setReportTargetId] = useState<string | null>(null);

  if (!isHydrated) {
    return null;
  }

  // Never allow direct deep links into /household/[id] to bypass the soft auth wall.
  if (!state.isAuthenticated) {
    return <Redirect href="/" />;
  }

  if (
    !household &&
    (isLoadingDiscovery || isLoadingConnections || isLoadingFallback || shouldFetchFallback)
  ) {
    return (
      <AppBottomSheet snapPoints={["55%", "90%"]} dimFromIndex={1}>
        <View style={[styles.fallbackContainer, { paddingBottom: bottomPadding }]}>
          <Text style={styles.eyebrow}>HOUSEHOLD DRAWER</Text>
          <ActivityIndicator size="large" color="#0F766E" />
          <Text style={styles.body}>Loading household…</Text>
        </View>
      </AppBottomSheet>
    );
  }

  if (!household && hasFallbackError && fallbackError && !isBlocked) {
    return (
      <AppBottomSheet snapPoints={["55%", "90%"]} dimFromIndex={1}>
        <View style={[styles.fallbackContainer, { paddingBottom: bottomPadding }]}>
          <Text style={styles.eyebrow}>HOUSEHOLD DRAWER</Text>
          <Text style={styles.title}>Unable to load household</Text>
          <Text style={styles.body}>{fallbackError.message}</Text>
          <Pressable
            style={styles.sayHelloBtn}
            onPress={() => {
              setFallbackError(null);
            }}
          >
            <Text style={styles.sayHelloText}>Retry</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => dismissOrReturnHome(router)}>
            <Text style={styles.secondaryButtonText}>Back to Map</Text>
          </Pressable>
        </View>
      </AppBottomSheet>
    );
  }

  if (!household || state.blockedHouseholdIds.includes(household.householdId)) {
    return (
      <AppBottomSheet snapPoints={["55%", "90%"]} dimFromIndex={1}>
        <View style={[styles.fallbackContainer, { paddingBottom: bottomPadding }]}>
          <Text style={styles.eyebrow}>HOUSEHOLD DRAWER</Text>
          <Text style={styles.title}>
            {household ? "Household blocked" : "Household unavailable"}
          </Text>
          <Text style={styles.body}>
            {household
              ? "You blocked this household. It is hidden from your map and all WhatsApp handoffs are revoked."
              : "This household could not be found."}
          </Text>
          <Pressable style={styles.secondaryButton} onPress={() => dismissOrReturnHome(router)}>
            <Text style={styles.secondaryButtonText}>Back to Map</Text>
          </Pressable>
        </View>
      </AppBottomSheet>
    );
  }

  const distanceMiles =
    state.confirmedNeighborhood &&
    household.hasActivePin &&
    household.publicLat !== null &&
    household.publicLng !== null
      ? haversineDistanceMeters(state.confirmedNeighborhood.fuzzedCenter, {
          lat: household.publicLat,
          lng: household.publicLng,
        }) / METERS_PER_MILE
      : null;

  function beginMemberBusy(memberId: string): boolean {
    if (busyMembersRef.current.has(memberId)) {
      return false;
    }
    busyMembersRef.current.add(memberId);
    setBusyMemberCounts((prev) => ({ ...prev, [memberId]: (prev[memberId] ?? 0) + 1 }));
    return true;
  }

  function endMemberBusy(memberId: string) {
    busyMembersRef.current.delete(memberId);
    setBusyMemberCounts((prev) => {
      const nextCount = (prev[memberId] ?? 0) - 1;
      if (nextCount > 0) {
        return { ...prev, [memberId]: nextCount };
      }
      const next = { ...prev };
      delete next[memberId];
      return next;
    });
  }

  function openComposer(member: PublicHouseholdMember, mode: ConnectionRelationshipType) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setComposer((prev) => {
      const next =
        prev && prev.memberId === member.userId && prev.mode === mode
          ? null
          : { memberId: member.userId, mode };
      composerRef.current = next;
      return next;
    });
    setIcebreakerDraft("");
    setIcebreakerError(null);
  }

  async function handleSendConnection(
    member: PublicHouseholdMember,
    mode: ConnectionRelationshipType,
    rawText: string,
  ) {
    let normalizedNote: string | null;
    if (mode === "known_friend") {
      const validated = validateKnownFriendNote(rawText);
      if (!validated.ok) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setIcebreakerError(validated.error);
        return;
      }
      normalizedNote = validated.text;
    } else {
      const validated = validateIcebreaker(rawText);
      if (!validated.ok) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setIcebreakerError(validated.error);
        return;
      }
      normalizedNote = validated.text;
    }

    if (!beginMemberBusy(member.userId)) {
      return;
    }
    setIcebreakerError(null);
    setActionError(null);
    try {
      await sendConnectionRequest({
        userId: member.userId,
        householdId: household!.householdId,
        icebreakerText: normalizedNote,
        relationshipType: mode,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (composerRef.current?.memberId === member.userId) {
        composerRef.current = null;
        setComposer(null);
        setIcebreakerDraft("");
      }
    } catch (err) {
      setIcebreakerError(
        err instanceof Error
          ? err.message
          : mode === "known_friend"
            ? "Unable to send friend confirmation."
            : "Unable to send introduction.",
      );
    } finally {
      endMemberBusy(member.userId);
    }
  }

  function confirmWithdraw(member: PublicHouseholdMember, connectionId: string) {
    const title = `Withdraw request to ${member.firstName}?`;
    const message = "They will no longer see your pending request in their inbox.";
    const execute = () => {
      if (!beginMemberBusy(member.userId)) {
        return;
      }
      setActionError(null);
      void withdrawConnectionRequest({ connectionId, userId: member.userId })
        .then(() => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        })
        .catch((err) => {
          setActionError(err instanceof Error ? err.message : "Unable to withdraw request.");
        })
        .finally(() => {
          endMemberBusy(member.userId);
        });
    };

    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`)) {
        execute();
      }
      return;
    }
    Alert.alert(title, message, [
      { text: "Keep", style: "cancel" },
      { text: "Withdraw", style: "destructive", onPress: execute },
    ]);
  }

  async function handleRespondIncoming(
    member: PublicHouseholdMember,
    connectionId: string,
    action: "accept" | "decline",
  ) {
    if (!beginMemberBusy(member.userId)) {
      return;
    }
    setActionError(null);
    try {
      await respondToConnectionRequest({
        connectionId,
        userId: member.userId,
        action,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to update connection.");
    } finally {
      endMemberBusy(member.userId);
    }
  }

  async function handleOpenWhatsapp(member: PublicHouseholdMember, connectionId: string) {
    if (!beginMemberBusy(member.userId)) {
      return;
    }
    setActionError(null);
    try {
      const url = await getWhatsappHandoffLink(connectionId);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const opened = await openWhatsappUrl(url);
      if (!opened) {
        setWhatsappFallbackNotice(
          `WhatsApp is unavailable on this device. Handoff link verified for ${member.firstName}.`,
        );
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Unable to retrieve WhatsApp handoff link.",
      );
    } finally {
      endMemberBusy(member.userId);
    }
  }

  async function handleVouch(memberId: string) {
    if (!beginMemberBusy(memberId)) {
      return;
    }
    setActionError(null);
    try {
      await vouchMember(memberId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to vouch right now.");
    } finally {
      endMemberBusy(memberId);
    }
  }

  async function handleReport(memberId: string, reasonCode: ReportReasonCode) {
    if (!beginMemberBusy(memberId)) {
      return;
    }
    setActionError(null);
    try {
      await reportMember(memberId, reasonCode);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setReportTargetId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to submit report.");
    } finally {
      endMemberBusy(memberId);
    }
  }

  function confirmBlockHousehold() {
    const title = `Block ${household!.displayLabel}?`;
    const message =
      "This immediately hides their household pin from your map and revokes WhatsApp handoffs.";

    function executeBlock() {
      if (isBlockingRef.current) {
        return;
      }
      isBlockingRef.current = true;
      void blockHousehold({
        householdId: household!.householdId,
        memberUserIds: household!.members.map((m) => m.userId),
      })
        .then(() => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          dismissOrReturnHome(router);
        })
        .catch((err) => {
          setActionError(err instanceof Error ? err.message : "Unable to block household.");
        })
        .finally(() => {
          isBlockingRef.current = false;
        });
    }

    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`)) {
        executeBlock();
      }
      return;
    }

    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Block",
        style: "destructive",
        onPress: executeBlock,
      },
    ]);
  }

  return (
    <AppBottomSheet snapPoints={["55%", "90%"]} dimFromIndex={1}>
      <SheetScrollView
        style={styles.container}
        automaticallyAdjustKeyboardInsets
        bottomPadding={20}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.header}>
          <View style={styles.headerBadges}>
            <View style={styles.lifeStageBadge}>
              <Text style={styles.lifeStageBadgeText}>
                {LIFE_STAGE_LABELS[household.lifeStage]}
              </Text>
            </View>
            {household.isVerifiedLocal ? (
              <View style={styles.verifiedBadge}>
                <Ionicons name="shield-checkmark" size={12} color="#0F766E" />
                <Text style={styles.verifiedBadgeText}>Verified Local</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.title}>{household.displayLabel}</Text>
          <Text style={styles.areaText}>
            Near {household.neighborhoodName}
            {!household.hasActivePin
              ? " · Pin paused"
              : distanceMiles !== null
                ? ` (~${distanceMiles.toFixed(1)} mi away)`
                : ""}
          </Text>
        </View>

        {whatsappFallbackNotice ? (
          <View style={styles.noticeBanner}>
            <Text style={styles.noticeText}>{whatsappFallbackNotice}</Text>
          </View>
        ) : null}

        {actionError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.icebreakerErrorText}>{actionError}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionHeading}>
          Linked Household Members ({household.members.length})
        </Text>

        {household.members.map((member) => {
          const liveConn = liveConnectionsByUserId[member.userId];
          const mockConn = isLiveMode ? undefined : state.connectionsByUserId[member.userId];
          const connStatus = liveConn?.status ?? mockConn?.status;
          const relationshipType =
            liveConn?.relationshipType ?? mockConn?.relationshipType ?? "neighbor_intro";
          const isKnownFriend = relationshipType === "known_friend";
          const icebreakerText = (
            liveConn?.icebreakerText ??
            mockConn?.icebreakerText ??
            ""
          ).trim();
          const isIncomingPending =
            liveConn?.direction === "incoming" && liveConn.status === "pending";
          const isMemberBusy = (busyMemberCounts[member.userId] ?? 0) > 0;
          const hasVouched = state.vouchedUserIds.includes(member.userId);
          const hasReported = state.reportedUserIds.includes(member.userId);
          const displayVouchCount =
            member.vouchCount + (!getSupabaseClient() && hasVouched ? 1 : 0);
          const vouchEligibility =
            connStatus === "accepted" && liveConn
              ? getVouchEligibility(liveConn.respondedAt, vouchClockMs)
              : null;
          const viewerInterests = myProfile?.interests ?? state.personalization.interests;
          const sharedInterests = member.interests.filter((i) =>
            viewerInterests.some((mine) => mine === i),
          );
          const presets = buildIcebreakerPresets({
            firstName: member.firstName,
            hometownName: member.hometownName,
            neighborhoodName: household.neighborhoodName,
            sharedInterests,
          });
          const knownFriendPresets = buildKnownFriendPresets({
            firstName: member.firstName,
            neighborhoodName: household.neighborhoodName,
          });
          const activeComposerMode = composer?.memberId === member.userId ? composer.mode : null;

          return (
            <View key={member.userId} style={styles.memberCard}>
              <View style={styles.memberTopRow}>
                <MemberAvatar
                  firstName={member.firstName}
                  avatarUrl={member.avatarUrl}
                  size={42}
                  backgroundColor={
                    connStatus === "accepted" && isKnownFriend ? "#4F46E5" : "#0F766E"
                  }
                  textStyle={styles.avatarInitial}
                />

                <View style={styles.memberInfoCol}>
                  <View style={styles.memberNameRow}>
                    <Text style={styles.memberName}>{member.firstName}</Text>
                    {member.ageBracket ? (
                      <View style={styles.agePill}>
                        <Text style={styles.agePillText}>
                          {AGE_BRACKET_LABELS[member.ageBracket]}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.hometownText}>{member.hometownName}</Text>
                  <View style={styles.vouchRow}>
                    <Ionicons name="ribbon" size={12} color="#B45309" />
                    <Text style={styles.vouchText}>
                      Vouched by {displayVouchCount} neighbor{displayVouchCount !== 1 ? "s" : ""}
                    </Text>
                  </View>
                  {member.isHometownVisitVerified ? (
                    <View style={styles.hometownVisitBadge}>
                      <Ionicons name="airplane" size={11} color="#0369A1" />
                      <Text style={styles.hometownVisitBadgeText}>Hometown Visit</Text>
                    </View>
                  ) : null}
                </View>

                <Pressable
                  onPress={() =>
                    setReportTargetId((prev) => (prev === member.userId ? null : member.userId))
                  }
                  accessibilityLabel={`Report ${member.firstName}`}
                  style={styles.reportIconBtn}
                >
                  <Ionicons
                    name="flag-outline"
                    size={16}
                    color={hasReported ? "#B45309" : "#64748B"}
                  />
                </Pressable>
              </View>

              {member.yearsInMetro || member.professionField || member.almaMater ? (
                <View style={styles.profileMetaRow}>
                  {member.yearsInMetro ? (
                    <View style={styles.profileMetaChip}>
                      <Ionicons name="time-outline" size={11} color="#475569" />
                      <Text style={styles.profileMetaChipText}>
                        {YEARS_IN_METRO_BADGE_LABELS[member.yearsInMetro]}
                      </Text>
                    </View>
                  ) : null}
                  {member.professionField ? (
                    <View style={styles.profileMetaChip}>
                      <Ionicons name="briefcase-outline" size={11} color="#475569" />
                      <Text style={styles.profileMetaChipText}>
                        {PROFESSION_FIELD_LABELS[member.professionField]}
                      </Text>
                    </View>
                  ) : null}
                  {member.almaMater ? (
                    <View style={styles.profileMetaChip}>
                      <Ionicons name="school-outline" size={11} color="#475569" />
                      <Text style={styles.profileMetaChipText} numberOfLines={1}>
                        {member.almaMater}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {member.bio?.trim() ? (
                <Text style={styles.memberBioText}>{member.bio.trim()}</Text>
              ) : null}

              {member.interests.length > 0 ? (
                <View style={styles.interestsRow}>
                  {member.interests.map((interest) => {
                    const isShared = sharedInterests.includes(interest);
                    return (
                      <View
                        key={interest}
                        style={[styles.interestChip, isShared && styles.interestChipShared]}
                      >
                        <Text
                          style={[
                            styles.interestChipText,
                            isShared && styles.interestChipTextShared,
                          ]}
                        >
                          {interest}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              {reportTargetId === member.userId ? (
                <View style={styles.reportBox}>
                  <Text style={styles.reportTitle}>
                    {hasReported ? "Report recorded for review." : `Report ${member.firstName}`}
                  </Text>
                  {!hasReported ? (
                    <View style={styles.reportOptionsRow}>
                      {REPORT_REASON_OPTIONS.map((opt) => (
                        <Pressable
                          key={opt.code}
                          style={styles.reportOptionChip}
                          disabled={isMemberBusy}
                          onPress={() => void handleReport(member.userId, opt.code)}
                        >
                          <Text style={styles.reportOptionText}>{opt.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {!connStatus ? (
                <View style={styles.actionArea}>
                  <View style={styles.dualActionRow}>
                    <Pressable
                      style={[
                        styles.sayHelloBtn,
                        styles.dualActionPrimary,
                        activeComposerMode === "neighbor_intro" && styles.btnActiveOutline,
                      ]}
                      onPress={() => openComposer(member, "neighbor_intro")}
                    >
                      <Ionicons name="hand-right" size={15} color="#FFFFFF" />
                      <Text style={styles.sayHelloText}>
                        {activeComposerMode === "neighbor_intro" ? "Hide Note" : "Say Hello"}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.alreadyKnowBtn,
                        activeComposerMode === "known_friend" && styles.alreadyKnowBtnActive,
                      ]}
                      onPress={() => openComposer(member, "known_friend")}
                    >
                      <Ionicons
                        name="people"
                        size={15}
                        color={activeComposerMode === "known_friend" ? "#FFFFFF" : "#4338CA"}
                      />
                      <Text
                        style={[
                          styles.alreadyKnowText,
                          activeComposerMode === "known_friend" && styles.alreadyKnowTextActive,
                        ]}
                      >
                        Already Know
                      </Text>
                    </Pressable>
                  </View>

                  {activeComposerMode === "neighbor_intro" ? (
                    <View style={styles.composerBox}>
                      {presets.length > 0 ? (
                        <>
                          <Text style={styles.composerLabel}>
                            1-Tap Gujarati / English Icebreakers
                          </Text>
                          {presets.map((preset) => (
                            <Pressable
                              key={preset}
                              style={styles.presetPill}
                              disabled={isMemberBusy}
                              onPress={() =>
                                void handleSendConnection(member, "neighbor_intro", preset)
                              }
                            >
                              <Text style={styles.presetPillText}>{preset}</Text>
                            </Pressable>
                          ))}
                        </>
                      ) : null}

                      <Text style={styles.composerLabel}>
                        Or write a short note ({icebreakerDraft.length}/{ICEBREAKER_MAX_LENGTH})
                      </Text>
                      <BottomSheetTextInput
                        style={styles.icebreakerInput}
                        value={icebreakerDraft}
                        onChangeText={(txt) => {
                          setIcebreakerDraft(txt);
                          setIcebreakerError(null);
                        }}
                        placeholder="Kem cho! Would love to connect..."
                        placeholderTextColor="#94A3B8"
                        multiline
                        editable={!isMemberBusy}
                        maxLength={ICEBREAKER_MAX_LENGTH + 20}
                      />
                      {icebreakerError ? (
                        <Text style={styles.icebreakerErrorText}>{icebreakerError}</Text>
                      ) : null}
                      <Pressable
                        style={styles.sendNoteBtn}
                        disabled={isMemberBusy}
                        onPress={() =>
                          void handleSendConnection(member, "neighbor_intro", icebreakerDraft)
                        }
                      >
                        {isMemberBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.sendNoteBtnText}>Send Introduction</Text>
                        )}
                      </Pressable>
                    </View>
                  ) : null}

                  {activeComposerMode === "known_friend" ? (
                    <View style={styles.knownFriendComposerBox}>
                      <Text style={styles.knownFriendTitle}>
                        Skip the stranger icebreaker — ask {member.firstName} to confirm you already
                        know each other.
                      </Text>
                      <Pressable
                        style={styles.confirmKnownFriendBtn}
                        disabled={isMemberBusy}
                        onPress={() =>
                          void handleSendConnection(member, "known_friend", icebreakerDraft)
                        }
                      >
                        {isMemberBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
                            <Text style={styles.confirmKnownFriendBtnText}>
                              Confirm We Know Each Other
                            </Text>
                          </>
                        )}
                      </Pressable>

                      <Text style={styles.composerLabel}>
                        Optional note ({icebreakerDraft.length}/{ICEBREAKER_MAX_LENGTH})
                      </Text>
                      {knownFriendPresets.map((preset) => (
                        <Pressable
                          key={preset}
                          style={styles.friendPresetPill}
                          disabled={isMemberBusy}
                          onPress={() => {
                            setIcebreakerDraft(preset);
                            setIcebreakerError(null);
                          }}
                        >
                          <Text style={styles.friendPresetPillText}>{preset}</Text>
                        </Pressable>
                      ))}
                      <BottomSheetTextInput
                        style={styles.icebreakerInput}
                        value={icebreakerDraft}
                        onChangeText={(txt) => {
                          setIcebreakerDraft(txt);
                          setIcebreakerError(null);
                        }}
                        placeholder="Add an optional quick note..."
                        placeholderTextColor="#94A3B8"
                        multiline
                        editable={!isMemberBusy}
                        maxLength={ICEBREAKER_MAX_LENGTH + 20}
                      />
                      {icebreakerError ? (
                        <Text style={styles.icebreakerErrorText}>{icebreakerError}</Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {connStatus === "pending" && isIncomingPending && liveConn ? (
                <View style={[styles.pendingBox, isKnownFriend && styles.pendingFriendBox]}>
                  <View style={styles.pendingHeader}>
                    <Ionicons
                      name={isKnownFriend ? "people" : "mail-unread"}
                      size={14}
                      color={isKnownFriend ? "#4338CA" : "#0369A1"}
                    />
                    <Text style={[styles.pendingTitle, isKnownFriend && styles.pendingFriendTitle]}>
                      {isKnownFriend
                        ? `${member.firstName} says you already know each other`
                        : `${member.firstName} sent you an introduction`}
                    </Text>
                  </View>
                  {icebreakerText.length > 0 ? (
                    <Text style={styles.pendingNote}>&ldquo;{icebreakerText}&rdquo;</Text>
                  ) : null}
                  <View style={styles.incomingActionsRow}>
                    <Pressable
                      style={isKnownFriend ? styles.acceptFriendBtn : styles.acceptBtn}
                      disabled={isMemberBusy}
                      onPress={() =>
                        void handleRespondIncoming(member, liveConn.connectionId, "accept")
                      }
                    >
                      <Text style={styles.acceptBtnText}>
                        {isKnownFriend ? "Confirm Friend" : "Accept"}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={styles.declineBtn}
                      disabled={isMemberBusy}
                      onPress={() =>
                        void handleRespondIncoming(member, liveConn.connectionId, "decline")
                      }
                    >
                      <Text style={styles.declineBtnText}>Decline</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {connStatus === "pending" && !isIncomingPending ? (
                <View style={[styles.pendingBox, isKnownFriend && styles.pendingFriendBox]}>
                  <View style={styles.pendingHeader}>
                    <Ionicons
                      name={isKnownFriend ? "people-outline" : "time"}
                      size={14}
                      color={isKnownFriend ? "#4338CA" : "#0369A1"}
                    />
                    <Text style={[styles.pendingTitle, isKnownFriend && styles.pendingFriendTitle]}>
                      {isKnownFriend ? "Friend Confirmation Sent" : "Introduction Sent"}
                    </Text>
                  </View>
                  {icebreakerText.length > 0 ? (
                    <Text style={styles.pendingNote} numberOfLines={2}>
                      &ldquo;{icebreakerText}&rdquo;
                    </Text>
                  ) : null}
                  {liveConn || (!isLiveMode && mockConn?.status === "pending") ? (
                    <Pressable
                      style={styles.withdrawInlineBtn}
                      disabled={isMemberBusy}
                      onPress={() => confirmWithdraw(member, liveConn?.connectionId ?? "")}
                    >
                      {isMemberBusy ? (
                        <ActivityIndicator size="small" color="#B91C1C" />
                      ) : (
                        <Text style={styles.withdrawInlineBtnText}>Withdraw</Text>
                      )}
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {connStatus === "accepted" && liveConn ? (
                <View style={styles.acceptedBox}>
                  <View
                    style={[
                      styles.connectedBadgePill,
                      isKnownFriend && styles.connectedFriendBadgePill,
                    ]}
                  >
                    <Ionicons
                      name={isKnownFriend ? "people" : "checkmark-circle"}
                      size={13}
                      color={isKnownFriend ? "#4338CA" : "#15803D"}
                    />
                    <Text
                      style={[
                        styles.connectedBadgeText,
                        isKnownFriend && styles.connectedFriendBadgeText,
                      ]}
                    >
                      {isKnownFriend ? "Known Friend ✓" : "Connected Neighbor ✓"}
                    </Text>
                  </View>

                  <Pressable
                    style={styles.whatsappBtn}
                    disabled={isMemberBusy}
                    onPress={() => void handleOpenWhatsapp(member, liveConn.connectionId)}
                  >
                    {isMemberBusy ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                    )}
                    <Text style={styles.whatsappBtnText}>
                      Message {member.firstName} on WhatsApp
                    </Text>
                  </Pressable>

                  {hasVouched || vouchEligibility?.eligible ? (
                    <View style={styles.vouchPromptBox}>
                      <Text style={styles.vouchPromptText}>
                        Did you connect with {member.firstName}? Vouch that they&apos;re genuinely
                        from {member.hometownDistrict}.
                      </Text>
                      <Pressable
                        style={[styles.vouchBtn, hasVouched && styles.vouchBtnDone]}
                        disabled={hasVouched || isMemberBusy}
                        onPress={() => void handleVouch(member.userId)}
                      >
                        <Text style={[styles.vouchBtnText, hasVouched && styles.vouchBtnTextDone]}>
                          {hasVouched ? "Vouched ✓" : "Vouch"}
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.vouchLockedBox}>
                      <Ionicons name="time-outline" size={14} color="#64748B" />
                      <Text style={styles.vouchLockedText}>
                        Vouching unlocks in{" "}
                        {vouchEligibility && vouchEligibility.remainingHours <= 1
                          ? "< 1h"
                          : `~${vouchEligibility?.remainingHours ?? 48}h`}{" "}
                        (48h after connecting)
                      </Text>
                    </View>
                  )}
                </View>
              ) : null}

              {connStatus === "declined" ? (
                <View style={styles.declinedBox}>
                  <Ionicons name="information-circle-outline" size={14} color="#64748B" />
                  <Text style={styles.declinedText}>Previous request was declined.</Text>
                </View>
              ) : null}
            </View>
          );
        })}

        <View style={styles.safetyFooter}>
          <Pressable style={styles.blockButton} onPress={confirmBlockHousehold}>
            <Ionicons name="ban" size={15} color="#B91C1C" />
            <Text style={styles.blockButtonText}>Block {household.displayLabel}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => dismissOrReturnHome(router)}>
            <Text style={styles.secondaryButtonText}>Close Drawer</Text>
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
  fallbackContainer: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 12,
  },
  scrollContent: {
    padding: 20,
    gap: 14,
  },
  header: {
    gap: 6,
  },
  headerBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  lifeStageBadge: {
    backgroundColor: "#F1F5F9",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  lifeStageBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F0FDFA",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#CCFBF1",
  },
  verifiedBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F766E",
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
  areaText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    color: "#475569",
  },
  noticeBanner: {
    backgroundColor: "#F0FDFA",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: "#CCFBF1",
  },
  noticeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#115E59",
  },
  errorBanner: {
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  incomingActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  acceptBtn: {
    flex: 1,
    backgroundColor: "#0F766E",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  acceptBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  declineBtn: {
    flex: 1,
    backgroundColor: "#E2E8F0",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  declineBtnText: {
    color: "#0F172A",
    fontSize: 13,
    fontWeight: "600",
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
    marginTop: 2,
  },
  memberCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  memberTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  avatarInitial: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "700",
  },
  memberInfoCol: {
    flex: 1,
    gap: 3,
  },
  memberNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  memberName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  agePill: {
    backgroundColor: "#E2E8F0",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  agePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  hometownText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F766E",
  },
  vouchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  vouchText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#92400E",
  },
  hometownVisitBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#E0F2FE",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 2,
  },
  hometownVisitBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0369A1",
  },
  reportIconBtn: {
    padding: 6,
  },
  interestsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  interestChip: {
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  interestChipShared: {
    backgroundColor: "#CCFBF1",
    borderColor: "#99F6E4",
  },
  interestChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
  },
  interestChipTextShared: {
    color: "#115E59",
  },
  reportBox: {
    backgroundColor: "#FEF3C7",
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  reportTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#92400E",
  },
  reportOptionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  reportOptionChip: {
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  reportOptionText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#92400E",
  },
  actionArea: {
    gap: 8,
  },
  dualActionRow: {
    flexDirection: "row",
    gap: 8,
  },
  dualActionPrimary: {
    flex: 1,
  },
  btnActiveOutline: {
    borderWidth: 2,
    borderColor: "#115E59",
  },
  sayHelloBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0F766E",
    borderRadius: 12,
    paddingVertical: 11,
  },
  sayHelloText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  alreadyKnowBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#EEF2FF",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  alreadyKnowBtnActive: {
    backgroundColor: "#4F46E5",
    borderColor: "#4F46E5",
  },
  alreadyKnowText: {
    color: "#4338CA",
    fontSize: 13,
    fontWeight: "700",
  },
  alreadyKnowTextActive: {
    color: "#FFFFFF",
  },
  knownFriendComposerBox: {
    backgroundColor: "#EEF2FF",
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  knownFriendTitle: {
    fontSize: 12,
    lineHeight: 17,
    color: "#312E81",
    fontWeight: "600",
  },
  confirmKnownFriendBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: "#4F46E5",
    borderRadius: 10,
    paddingVertical: 11,
  },
  confirmKnownFriendBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  friendPresetPill: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  friendPresetPillText: {
    fontSize: 12,
    lineHeight: 16,
    color: "#3730A3",
    fontWeight: "600",
  },
  composerBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  composerLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
  },
  presetPill: {
    backgroundColor: "#F0FDFA",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#CCFBF1",
  },
  presetPillText: {
    fontSize: 12,
    lineHeight: 17,
    color: "#115E59",
    fontWeight: "600",
  },
  icebreakerInput: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    fontSize: 13,
    color: "#0F172A",
    minHeight: 56,
    textAlignVertical: "top",
  },
  icebreakerErrorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  sendNoteBtn: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  sendNoteBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  pendingBox: {
    backgroundColor: "#EFF6FF",
    borderRadius: 12,
    padding: 10,
    gap: 6,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  pendingFriendBox: {
    backgroundColor: "#EEF2FF",
    borderColor: "#C7D2FE",
  },
  pendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pendingTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: "700",
    color: "#1E40AF",
  },
  pendingFriendTitle: {
    color: "#3730A3",
  },
  acceptFriendBtn: {
    flex: 1,
    backgroundColor: "#4F46E5",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  withdrawInlineBtn: {
    alignSelf: "flex-start",
    backgroundColor: "#FEF2F2",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "#FECACA",
    marginTop: 2,
  },
  withdrawInlineBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#B91C1C",
  },
  connectedBadgePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#DCFCE7",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  connectedFriendBadgePill: {
    backgroundColor: "#EEF2FF",
    borderColor: "#C7D2FE",
  },
  connectedBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#15803D",
  },
  connectedFriendBadgeText: {
    color: "#4338CA",
  },
  declinedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  declinedText: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "600",
  },
  pendingNote: {
    fontSize: 12,
    color: "#1E3A8A",
    fontStyle: "italic",
  },
  simAcceptBtn: {
    alignSelf: "flex-start",
    backgroundColor: "#DBEAFE",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  simAcceptText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  acceptedBox: {
    gap: 8,
  },
  whatsappBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#16A34A",
    borderRadius: 12,
    paddingVertical: 12,
  },
  whatsappBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  vouchPromptBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFFBEB",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  vouchPromptText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    color: "#92400E",
    fontWeight: "600",
  },
  vouchBtn: {
    backgroundColor: "#D97706",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  vouchBtnDone: {
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  vouchBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  vouchBtnTextDone: {
    color: "#92400E",
  },
  vouchLockedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  vouchLockedText: {
    flex: 1,
    fontSize: 12,
    color: "#475569",
    fontWeight: "500",
  },
  safetyFooter: {
    gap: 10,
    marginTop: 4,
  },
  blockButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#FEF2F2",
    borderRadius: 14,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  blockButtonText: {
    color: "#B91C1C",
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryButton: {
    backgroundColor: "#F1F5F9",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
  },
  secondaryButtonText: {
    color: "#0F172A",
    fontSize: 15,
    fontWeight: "600",
  },
  profileMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  profileMetaChip: {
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
  profileMetaChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
  },
  memberBioText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#334155",
  },
});
