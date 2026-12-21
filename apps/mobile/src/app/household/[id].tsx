import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  AGE_BRACKET_LABELS,
  ICEBREAKER_MAX_LENGTH,
  LIFE_STAGE_LABELS,
  METERS_PER_MILE,
  REPORT_REASON_OPTIONS,
  buildIcebreakerPresets,
  getVouchEligibility,
  haversineDistanceMeters,
  parseHouseholdIdParam,
  validateIcebreaker,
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

export default function HouseholdDrawerSheet() {
  const router = useRouter();
  const bottomPadding = useSheetBottomPadding(20);
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const {
    state,
    isHydrated,
    liveHouseholds,
    isLoadingDiscovery,
    liveConnectionsByUserId,
    vouchClockMs,
    sendConnectionRequest,
    respondToConnectionRequest,
    getWhatsappHandoffLink,
    vouchMember,
    blockHousehold,
    reportMember,
  } = useAppFlow();

  const householdId = parseHouseholdIdParam(params.id);
  const cachedHousehold = householdId
    ? liveHouseholds.find((h) => h.householdId === householdId)
    : undefined;
  const [resolvedFallback, setResolvedFallback] = useState<{
    householdId: string;
    household: (typeof liveHouseholds)[number] | null;
  } | null>(null);
  const [fallbackError, setFallbackError] = useState<{
    householdId: string;
    message: string;
  } | null>(null);
  const [isLoadingFallback, setIsLoadingFallback] = useState(false);

  const isBlocked = Boolean(householdId && state.blockedHouseholdIds.includes(householdId));
  const hasFallbackError = Boolean(householdId && fallbackError?.householdId === householdId);
  const shouldFetchFallback = Boolean(
    isHydrated &&
    state.isAuthenticated &&
    householdId &&
    !cachedHousehold &&
    !isBlocked &&
    !isLoadingDiscovery &&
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
      setIsLoadingFallback(true);
      try {
        // Re-query through the authorized map-query Edge Function with unfiltered max-clamped
        // bounds so households excluded by active discovery filters still resolve safely.
        const allNearby = await fetchLiveMatchingHouseholds({
          center,
          selectedOrigin: null,
          filters: {
            originMode: "all_gujarat",
            radiusMiles: 25,
            ageBrackets: [],
            lifeStages: [],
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
        if (!cancelled) {
          setIsLoadingFallback(false);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [householdId, shouldFetchFallback, state.confirmedNeighborhood]);

  const household =
    cachedHousehold ??
    (resolvedFallback?.householdId === householdId ? resolvedFallback.household : null) ??
    undefined;

  const [composingMemberId, setComposingMemberId] = useState<string | null>(null);
  const composingMemberIdRef = useRef<string | null>(null);
  const [icebreakerDraft, setIcebreakerDraft] = useState("");
  const [icebreakerError, setIcebreakerError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyMemberCounts, setBusyMemberCounts] = useState<Record<string, number>>({});
  const [whatsappFallbackNotice, setWhatsappFallbackNotice] = useState<string | null>(null);
  const [reportTargetId, setReportTargetId] = useState<string | null>(null);

  if (!isHydrated) {
    return null;
  }

  // Never allow direct deep links into /household/[id] to bypass the soft auth wall.
  if (!state.isAuthenticated) {
    return <Redirect href="/" />;
  }

  if (!household && (isLoadingDiscovery || isLoadingFallback || shouldFetchFallback)) {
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

  const distanceMiles = state.confirmedNeighborhood
    ? haversineDistanceMeters(state.confirmedNeighborhood.fuzzedCenter, {
        lat: household.publicLat,
        lng: household.publicLng,
      }) / METERS_PER_MILE
    : null;

  function beginMemberBusy(memberId: string) {
    setBusyMemberCounts((prev) => ({ ...prev, [memberId]: (prev[memberId] ?? 0) + 1 }));
  }

  function endMemberBusy(memberId: string) {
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

  function openComposer(member: PublicHouseholdMember) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setComposingMemberId((prev) => {
      const next = prev === member.userId ? null : member.userId;
      composingMemberIdRef.current = next;
      return next;
    });
    setIcebreakerDraft("");
    setIcebreakerError(null);
  }

  async function handleSendIcebreaker(member: PublicHouseholdMember, rawText: string) {
    const validated = validateIcebreaker(rawText);
    if (!validated.ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setIcebreakerError(validated.error);
      return;
    }
    beginMemberBusy(member.userId);
    setIcebreakerError(null);
    setActionError(null);
    try {
      await sendConnectionRequest({
        userId: member.userId,
        householdId: household!.householdId,
        icebreakerText: validated.text,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (composingMemberIdRef.current === member.userId) {
        composingMemberIdRef.current = null;
        setComposingMemberId(null);
        setIcebreakerDraft("");
      }
    } catch (err) {
      setIcebreakerError(err instanceof Error ? err.message : "Unable to send introduction.");
    } finally {
      endMemberBusy(member.userId);
    }
  }

  async function handleRespondIncoming(
    member: PublicHouseholdMember,
    connectionId: string,
    action: "accept" | "decline",
  ) {
    beginMemberBusy(member.userId);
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
    beginMemberBusy(member.userId);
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
    beginMemberBusy(memberId);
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
    beginMemberBusy(memberId);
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
            {distanceMiles !== null ? ` (~${distanceMiles.toFixed(1)} mi away)` : ""}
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
          const mockConn = state.connectionsByUserId[member.userId];
          const connStatus = liveConn?.status ?? mockConn?.status;
          const icebreakerText = liveConn?.icebreakerText ?? mockConn?.icebreakerText ?? "";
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
          const sharedInterests = member.interests.filter((i) =>
            state.personalization.interests.some((mine) => mine === i),
          );
          const presets = buildIcebreakerPresets({
            firstName: member.firstName,
            hometownName: member.hometownName,
            neighborhoodName: household.neighborhoodName,
            sharedInterests,
          });
          const isComposing = composingMemberId === member.userId;

          return (
            <View key={member.userId} style={styles.memberCard}>
              <View style={styles.memberTopRow}>
                <MemberAvatar
                  firstName={member.firstName}
                  avatarUrl={member.avatarUrl}
                  size={42}
                  backgroundColor="#0F766E"
                  style={styles.avatarCircle}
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
                  <Pressable style={styles.sayHelloBtn} onPress={() => openComposer(member)}>
                    <Ionicons name="hand-right" size={15} color="#FFFFFF" />
                    <Text style={styles.sayHelloText}>
                      {isComposing ? "Hide Note" : `Say Hello to ${member.firstName}`}
                    </Text>
                  </Pressable>

                  {isComposing ? (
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
                              onPress={() => void handleSendIcebreaker(member, preset)}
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
                        onPress={() => void handleSendIcebreaker(member, icebreakerDraft)}
                      >
                        {isMemberBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.sendNoteBtnText}>Send Introduction</Text>
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {connStatus === "pending" && isIncomingPending && liveConn ? (
                <View style={styles.pendingBox}>
                  <View style={styles.pendingHeader}>
                    <Ionicons name="mail-unread" size={14} color="#0369A1" />
                    <Text style={styles.pendingTitle}>
                      {member.firstName} sent you an introduction
                    </Text>
                  </View>
                  <Text style={styles.pendingNote}>&ldquo;{icebreakerText}&rdquo;</Text>
                  <View style={styles.incomingActionsRow}>
                    <Pressable
                      style={styles.acceptBtn}
                      disabled={isMemberBusy}
                      onPress={() =>
                        void handleRespondIncoming(member, liveConn.connectionId, "accept")
                      }
                    >
                      <Text style={styles.acceptBtnText}>Accept</Text>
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
                <View style={styles.pendingBox}>
                  <View style={styles.pendingHeader}>
                    <Ionicons name="time" size={14} color="#0369A1" />
                    <Text style={styles.pendingTitle}>Introduction Sent</Text>
                  </View>
                  <Text style={styles.pendingNote} numberOfLines={2}>
                    &ldquo;{icebreakerText}&rdquo;
                  </Text>
                </View>
              ) : null}

              {connStatus === "accepted" && liveConn ? (
                <View style={styles.acceptedBox}>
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
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#0F766E",
    alignItems: "center",
    justifyContent: "center",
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
  pendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pendingTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1E40AF",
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
});
