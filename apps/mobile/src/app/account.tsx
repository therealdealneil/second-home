import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  buildHouseholdInviteWhatsappUrl,
  searchGujaratLocations,
  validateCapturedGpsFix,
  type BlockedHouseholdSummary,
  type GujaratLocation,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { AppBottomSheet, useAppBottomSheetClose } from "@/components/AppBottomSheet";
import { MemberAvatar } from "@/components/MemberAvatar";
import { SheetHeader } from "@/components/SheetHeader";
import { SheetScrollView } from "@/components/SheetScrollView";
import { fetchBlockedHouseholds } from "@/lib/api";
import { clearStoredAppleAttestKey } from "@/lib/attestation";
import { openLegalUrl } from "@/lib/navigation";
import { getSupabaseClient } from "@/lib/supabase";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { useAppFlow } from "@/state/AppFlowContext";
import { COLORS, RADII, SPACING } from "@/theme/tokens";

function confirmDialog(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
) {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    {
      text: confirmLabel,
      style: "destructive",
      onPress: onConfirm,
    },
  ]);
}

export default function AccountSheet() {
  const { isHydrated, authSession } = useAppFlow();

  if (!isHydrated) {
    return null;
  }

  if (!authSession?.user) {
    return <Redirect href="/" />;
  }

  return (
    <AppBottomSheet snapPoints={["80%", "92%"]}>
      <AccountSheetBody />
    </AppBottomSheet>
  );
}

function AccountSheetBody() {
  const router = useRouter();
  const closeSheet = useAppBottomSheetClose();
  const {
    state,
    authSession,
    accountStatus,
    myHousehold,
    myProfile,
    toggleGhostMode,
    setWhatsappAlertsOptIn,
    updateMyHometown,
    updateHouseholdLocation,
    unblockHousehold,
    signOut,
    deleteAccount,
  } = useAppFlow();
  const [busyAction, setBusyAction] = useState<
    "sign_out" | "delete" | "alerts" | "ghost" | "unblock" | "hometown" | "location" | null
  >(null);
  const [isEditingHometown, setIsEditingHometown] = useState(false);
  const [hometownQuery, setHometownQuery] = useState("");
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [blockedHouseholds, setBlockedHouseholds] = useState<BlockedHouseholdSummary[]>([]);
  const [isLoadingBlocked, setIsLoadingBlocked] = useState(false);
  const [blockedError, setBlockedError] = useState<string | null>(null);
  const blockedRequestGenRef = useRef(0);
  const isMountedRef = useRef(true);
  const activeUserIdRef = useRef<string | null>(authSession?.user?.id ?? null);
  useEffect(() => {
    activeUserIdRef.current = authSession?.user?.id ?? null;
  }, [authSession?.user?.id]);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadBlockedHouseholds = useCallback(async () => {
    if (!getSupabaseClient() || !authSession?.user?.id) {
      return;
    }
    const gen = ++blockedRequestGenRef.current;
    setIsLoadingBlocked(true);
    setBlockedError(null);
    try {
      const rows = await fetchBlockedHouseholds();
      if (gen === blockedRequestGenRef.current) {
        setBlockedHouseholds(rows);
      }
    } catch (err) {
      if (gen === blockedRequestGenRef.current) {
        setBlockedError(
          err instanceof Error ? err.message : "Unable to load blocked families right now.",
        );
      }
    } finally {
      if (gen === blockedRequestGenRef.current) {
        setIsLoadingBlocked(false);
      }
    }
  }, [authSession?.user?.id]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadBlockedHouseholds();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadBlockedHouseholds]);

  const hometownSuggestions = useMemo(
    () => (isEditingHometown ? searchGujaratLocations(hometownQuery, 6) : []),
    [hometownQuery, isEditingHometown],
  );

  async function runSelectHometown(origin: GujaratLocation) {
    setErrorMessage(null);
    setLocationNotice(null);
    setBusyAction("hometown");
    try {
      await updateMyHometown(origin);
      setIsEditingHometown(false);
      setHometownQuery("");
      setLocationNotice(`Gujarat origin updated to ${origin.displayName}.`);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Unable to update your Gujarat origin right now.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function runUpdateLocationViaGps() {
    const initiatingUserId = authSession?.user?.id ?? null;
    setErrorMessage(null);
    setLocationNotice(null);
    setBusyAction("location");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!isMountedRef.current || activeUserIdRef.current !== initiatingUserId) {
        return;
      }
      if (permission.status !== "granted") {
        setErrorMessage("Location permission is required to update your San Antonio area.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (!isMountedRef.current || activeUserIdRef.current !== initiatingUserId) {
        return;
      }
      const validation = validateCapturedGpsFix({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        mocked: position.mocked === true,
      });
      if (!validation.ok) {
        setErrorMessage(
          validation.reason === "mock_gps"
            ? "Mock GPS detected. Disable simulated location apps and try again."
            : "Your current GPS fix appears outside Greater San Antonio.",
        );
        return;
      }
      const wasVerifiedLocal = Boolean(myHousehold?.isVerifiedLocal);
      const updated = await updateHouseholdLocation({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracyMeters: position.coords.accuracy ?? null,
        mocked: position.mocked === true,
      });
      if (!isMountedRef.current || activeUserIdRef.current !== initiatingUserId) {
        return;
      }
      setLocationNotice(
        wasVerifiedLocal && !updated.isVerifiedLocal
          ? `San Antonio area updated to ${updated.neighborhoodName}. Verified Local badge reset until your next check-ins.`
          : `San Antonio area updated to ${updated.neighborhoodName}.`,
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      if (isMountedRef.current && activeUserIdRef.current === initiatingUserId) {
        setErrorMessage(
          err instanceof Error ? err.message : "Unable to update your San Antonio location.",
        );
      }
    } finally {
      if (isMountedRef.current) {
        setBusyAction(null);
      }
    }
  }

  async function runUnblockHousehold(household: BlockedHouseholdSummary) {
    setErrorMessage(null);
    setBusyAction("unblock");
    setUnblockingId(household.householdId);
    blockedRequestGenRef.current += 1;
    try {
      await unblockHousehold(household.householdId);
      setBlockedHouseholds((prev) =>
        prev.filter((item) => item.householdId !== household.householdId),
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : `Unable to unblock ${household.displayLabel}.`,
      );
    } finally {
      setIsLoadingBlocked(false);
      setUnblockingId(null);
      setBusyAction(null);
    }
  }

  if (!authSession?.user) {
    return null;
  }

  const isBusy = busyAction !== null;
  const isPhoneVerified = Boolean(authSession.user.phone_confirmed_at);
  const canEditProfile =
    (accountStatus === "active" || accountStatus === "paused") && Boolean(myProfile);
  const privacyUrl =
    process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL?.trim() || "https://getsecondhome.com/privacy";
  const termsUrl = process.env.EXPO_PUBLIC_TERMS_URL?.trim() || "https://getsecondhome.com/terms";

  const isBlocked = accountStatus === "suspended" || accountStatus === "quarantined";
  const isPaused = state.isGhostMode || accountStatus === "paused";
  const statusLabel = !isPhoneVerified
    ? "Phone Pending"
    : accountStatus === "suspended"
      ? "Suspended"
      : accountStatus === "quarantined"
        ? "Under Review"
        : isPaused
          ? "Ghost Mode"
          : accountStatus === "pending_household"
            ? "Setup Pending"
            : accountStatus === "active"
              ? "Active"
              : "Unresolved";

  async function runSignOut() {
    setErrorMessage(null);
    setBusyAction("sign_out");
    const userId = authSession?.user?.id;
    try {
      await signOut();
      await clearStoredAppleAttestKey(userId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to sign out right now.");
    } finally {
      setBusyAction(null);
    }
  }

  async function runDeleteAccount() {
    setErrorMessage(null);
    setBusyAction("delete");
    const userId = authSession?.user?.id;
    try {
      const result = await deleteAccount();
      await clearStoredAppleAttestKey(userId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      if (result.appleRevocation === "manual_required") {
        const msg =
          "Your Second Home account is deleted. To also revoke Sign in with Apple on your device, open Settings > [Your Name] > Sign-In & Security > Sign in with Apple > Second Home > Stop Using Apple ID.";
        if (Platform.OS === "web") {
          if (typeof window !== "undefined") {
            window.alert(msg);
          }
          router.replace("/");
        } else {
          Alert.alert("Account Deleted", msg, [{ text: "OK", onPress: () => router.replace("/") }]);
        }
        return;
      }
      router.replace("/");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to delete your account right now.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  const statusTone = isBlocked
    ? "danger"
    : !isPhoneVerified || isPaused || accountStatus !== "active"
      ? "amber"
      : "teal";

  const householdTitle = myProfile?.firstName ?? myHousehold?.displayLabel ?? "Your Household";
  const householdInitial = householdTitle.trim().slice(0, 1).toUpperCase() || "H";

  return (
    <SheetScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      bottomPadding={20}
    >
      <SheetHeader title="Your Account" closeDisabled={isBusy} onClose={closeSheet} />

      {/* Profile summary */}
      <View style={styles.summaryCard}>
        <Pressable
          accessibilityRole={canEditProfile ? "button" : undefined}
          accessibilityLabel={canEditProfile ? "Edit profile and photo" : undefined}
          disabled={!canEditProfile || isBusy}
          style={({ pressed }) => [
            styles.summaryTopRow,
            pressed && canEditProfile && !isBusy && styles.profileHeaderCardPressed,
            isBusy && styles.buttonDisabled,
          ]}
          onPress={() => {
            if (!canEditProfile) return;
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/edit-profile");
          }}
        >
          <View style={styles.avatarWrap}>
            {myProfile ? (
              <MemberAvatar
                firstName={myProfile.firstName}
                avatarUrl={myProfile.avatarUrl}
                size={46}
                backgroundColor={COLORS.primary}
                textStyle={styles.avatarInitial}
              />
            ) : (
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarInitial}>{householdInitial}</Text>
              </View>
            )}
            {canEditProfile ? (
              <View style={styles.avatarEditBadge}>
                <Ionicons name="camera" size={10} color={COLORS.white} />
              </View>
            ) : null}
          </View>

          <View style={styles.summaryTitleCol}>
            <View style={styles.summaryNameRow}>
              <Text style={styles.householdTitle} numberOfLines={1}>
                {householdTitle}
              </Text>
              <View
                style={[
                  styles.statusPill,
                  statusTone === "amber" && styles.statusPillAmber,
                  statusTone === "danger" && styles.statusPillDanger,
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    statusTone === "amber" && styles.statusPillTextAmber,
                    statusTone === "danger" && styles.statusPillTextDanger,
                  ]}
                >
                  {statusLabel}
                </Text>
              </View>
            </View>
            <Text style={styles.locationSummary} numberOfLines={2}>
              {myProfile?.bio?.trim() ||
                (canEditProfile
                  ? "Add a photo & short bio so neighbors recognize you"
                  : "Complete setup to appear on the map")}
            </Text>
          </View>
          {canEditProfile ? (
            <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
          ) : null}
        </Pressable>

        <View style={styles.badgesRow}>
          <View style={[styles.badgePill, !isPhoneVerified && styles.badgePillAmber]}>
            <Ionicons
              name={isPhoneVerified ? "checkmark-circle" : "time-outline"}
              size={12}
              color={isPhoneVerified ? COLORS.primary : COLORS.amber}
            />
            <Text style={[styles.badgePillText, !isPhoneVerified && styles.badgePillTextAmber]}>
              {isPhoneVerified ? "Phone Verified" : "Phone Pending"}
            </Text>
          </View>

          {myHousehold?.isVerifiedLocal ? (
            <View style={[styles.badgePill, styles.badgePillSecondary]}>
              <Ionicons name="shield-checkmark" size={12} color={COLORS.secondary} />
              <Text style={[styles.badgePillText, styles.badgePillTextSecondary]}>
                Verified Local
              </Text>
            </View>
          ) : null}

          {myHousehold?.isHometownVisitVerified ? (
            <View style={[styles.badgePill, styles.badgePillSky]}>
              <Ionicons name="airplane" size={12} color={COLORS.sky} />
              <Text style={[styles.badgePillText, styles.badgePillTextSky]}>Hometown Visit</Text>
            </View>
          ) : null}
        </View>

        {myHousehold && !myHousehold.isVerifiedLocal ? (
          <Text style={styles.trustHint}>
            Check in across 7 days in San Antonio to earn Verified Local.
          </Text>
        ) : null}
      </View>

      {/* Locations */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>LOCATIONS</Text>
        <View style={styles.groupCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingTextCol}>
              <Text style={styles.settingTitle}>San Antonio Area</Text>
              <Text style={styles.settingSub}>
                {state.confirmedNeighborhood?.label ?? "Not confirmed"}
                {myHousehold && !myHousehold.isHouseholdAdmin ? " · Managed by admin" : ""}
              </Text>
            </View>
            {myHousehold?.isHouseholdAdmin ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Update San Antonio location via GPS"
                disabled={isBusy}
                style={[styles.inlineActionBtn, isBusy && styles.buttonDisabled]}
                onPress={() =>
                  confirmDialog(
                    "Update San Antonio location?",
                    "Uses your live hardware GPS to move the shared household pin (cooldown: 30 days after the first 24 hours). Moving more than 2 miles resets Verified Local.",
                    "Update via GPS",
                    () => void runUpdateLocationViaGps(),
                  )
                }
              >
                {busyAction === "location" ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Text style={styles.inlineActionText}>Update GPS</Text>
                )}
              </Pressable>
            ) : null}
          </View>

          <View style={styles.divider} />

          <View style={styles.settingRow}>
            <View style={styles.settingTextCol}>
              <Text style={styles.settingTitle}>Gujarat Origin</Text>
              <Text style={styles.settingSub}>
                {state.selectedOrigin?.displayName ?? "Not selected"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isEditingHometown ? "Cancel editing Gujarat origin" : "Edit Gujarat origin"
              }
              disabled={isBusy || !myHousehold}
              style={[styles.inlineActionBtn, (isBusy || !myHousehold) && styles.buttonDisabled]}
              onPress={() => {
                setErrorMessage(null);
                setLocationNotice(null);
                setIsEditingHometown((prev) => !prev);
                setHometownQuery("");
              }}
            >
              <Text style={styles.inlineActionText}>{isEditingHometown ? "Cancel" : "Edit"}</Text>
            </Pressable>
          </View>

          {isEditingHometown ? (
            <View style={styles.hometownEditorBox}>
              <BottomSheetTextInput
                accessibilityLabel="Search Gujarat hometown"
                style={styles.hometownInput}
                value={hometownQuery}
                onChangeText={setHometownQuery}
                placeholder="Search city, taluka, or district..."
                placeholderTextColor={COLORS.placeholder}
                editable={!isBusy}
                autoCorrect={false}
              />
              {busyAction === "hometown" ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <View style={styles.hometownResults}>
                  {hometownSuggestions.map((loc) => (
                    <Pressable
                      key={loc.id}
                      accessibilityRole="button"
                      style={styles.hometownOptionRow}
                      disabled={isBusy}
                      onPress={() => void runSelectHometown(loc)}
                    >
                      <Text style={styles.hometownOptionName} numberOfLines={1}>
                        {loc.displayName}
                      </Text>
                      <Text style={styles.hometownOptionMeta}>{loc.type}</Text>
                    </Pressable>
                  ))}
                  {hometownSuggestions.length === 0 ? (
                    <Text style={styles.emptyBlockedText}>No matching Gujarat locations.</Text>
                  ) : null}
                </View>
              )}
              <Text style={styles.settingSub}>
                Changing your hometown resets Hometown Visit (7-day cooldown after 24 hours).
              </Text>
            </View>
          ) : null}
        </View>
        {locationNotice ? <Text style={styles.locationNotice}>{locationNotice}</Text> : null}
      </View>

      {/* Privacy & alerts */}
      {myHousehold ? (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>PRIVACY &amp; ALERTS</Text>
          <View style={styles.groupCard}>
            <View style={styles.settingRow}>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingTitle}>Ghost Mode</Text>
                <Text style={styles.settingSub}>Hide your pin from the map</Text>
              </View>
              <Switch
                accessibilityLabel="Ghost Mode"
                disabled={isBusy}
                value={state.isGhostMode}
                trackColor={{ false: COLORS.borderStrong, true: COLORS.primary }}
                onValueChange={(nextValue) => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setErrorMessage(null);
                  setBusyAction("ghost");
                  void toggleGhostMode(nextValue)
                    .catch((err) => {
                      setErrorMessage(
                        err instanceof Error ? err.message : "Unable to update Ghost Mode.",
                      );
                    })
                    .finally(() => setBusyAction(null));
                }}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingTitle}>WhatsApp Match Alerts</Text>
                <Text style={styles.settingSub}>
                  Alert when district neighbors join within 10 mi
                </Text>
              </View>
              <Switch
                accessibilityLabel="WhatsApp Match Alerts"
                disabled={isBusy}
                value={myHousehold.whatsappAlertsOptIn}
                trackColor={{ false: COLORS.borderStrong, true: COLORS.primary }}
                onValueChange={(nextValue) => {
                  setErrorMessage(null);
                  setBusyAction("alerts");
                  void setWhatsappAlertsOptIn(nextValue)
                    .catch((err) => {
                      setErrorMessage(
                        err instanceof Error
                          ? err.message
                          : "Unable to update WhatsApp alert preference.",
                      );
                    })
                    .finally(() => setBusyAction(null));
                }}
              />
            </View>
          </View>
        </View>
      ) : null}

      {/* Community actions */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>COMMUNITY</Text>
        <View style={styles.groupCard}>
          {myHousehold?.inviteCode ? (
            <>
              <Pressable
                accessibilityRole="button"
                style={styles.listRow}
                onPress={() => {
                  const code = myHousehold.inviteCode;
                  if (!code) return;
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  void openWhatsappUrl(buildHouseholdInviteWhatsappUrl(code)).then((opened) => {
                    setInviteNotice(
                      opened
                        ? "WhatsApp invite opened."
                        : `WhatsApp unavailable — share code: ${code}`,
                    );
                  });
                }}
              >
                <View style={[styles.listIconWrap, styles.listIconWhatsapp]}>
                  <Ionicons name="logo-whatsapp" size={18} color={COLORS.whatsappDark} />
                </View>
                <View style={styles.listTextCol}>
                  <Text style={styles.settingTitle}>Invite Family</Text>
                  <Text style={styles.settingSub}>
                    Share code {myHousehold.inviteCode} via WhatsApp
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.placeholder} />
              </Pressable>
              <View style={styles.divider} />
            </>
          ) : null}

          <Pressable
            accessibilityRole="button"
            style={styles.listRow}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push("/hometown-card");
            }}
          >
            <View style={[styles.listIconWrap, styles.listIconTeal]}>
              <Ionicons name="share-social-outline" size={18} color={COLORS.primary} />
            </View>
            <View style={styles.listTextCol}>
              <Text style={styles.settingTitle}>Share Hometown Card</Text>
              <Text style={styles.settingSub}>Post neighborhood stats to WhatsApp</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.placeholder} />
          </Pressable>
        </View>
        {inviteNotice ? <Text style={styles.inviteNotice}>{inviteNotice}</Text> : null}
      </View>

      {/* Blocked families */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionLabel}>BLOCKED FAMILIES</Text>
          {isLoadingBlocked ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh blocked families"
              hitSlop={6}
              disabled={isBusy}
              onPress={() => void loadBlockedHouseholds()}
            >
              <Ionicons name="refresh" size={15} color={COLORS.muted} />
            </Pressable>
          )}
        </View>
        <View style={styles.groupCard}>
          {blockedError ? (
            <View style={styles.blockedEmptyPad}>
              <Text style={styles.emptyBlockedText}>{blockedError}</Text>
            </View>
          ) : blockedHouseholds.length === 0 && !isLoadingBlocked ? (
            <View style={styles.blockedEmptyPad}>
              <Text style={styles.emptyBlockedText}>You haven&apos;t blocked any families.</Text>
            </View>
          ) : (
            <View style={styles.blockedList}>
              {blockedHouseholds.map((item) => {
                const isRowBusy = unblockingId === item.householdId;
                return (
                  <View key={item.householdId} style={styles.blockedRow}>
                    <View style={styles.blockedInfo}>
                      <Text style={styles.blockedName} numberOfLines={1}>
                        {item.displayLabel}
                      </Text>
                      <Text style={styles.blockedMeta} numberOfLines={1}>
                        {item.neighborhoodName}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Unblock ${item.displayLabel}`}
                      disabled={isBusy}
                      style={[styles.unblockBtn, isBusy && styles.buttonDisabled]}
                      onPress={() =>
                        confirmDialog(
                          `Unblock ${item.displayLabel}?`,
                          "They will be able to appear on your map again as an unconnected household. Previous connections and WhatsApp links are not restored.",
                          "Unblock",
                          () => void runUnblockHousehold(item),
                        )
                      }
                    >
                      {isRowBusy ? (
                        <ActivityIndicator size="small" color={COLORS.primary} />
                      ) : (
                        <Text style={styles.unblockBtnText}>Unblock</Text>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </View>

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <Ionicons name="warning" size={16} color={COLORS.danger} />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      {/* Session & legal */}
      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          style={[styles.signOutButton, isBusy && styles.buttonDisabled]}
          disabled={isBusy}
          onPress={() =>
            confirmDialog(
              "Sign out?",
              "You can sign back in anytime with Apple or Google.",
              "Sign Out",
              () => void runSignOut(),
            )
          }
        >
          {busyAction === "sign_out" ? (
            <ActivityIndicator size="small" color={COLORS.ink} />
          ) : (
            <Ionicons name="log-out-outline" size={17} color={COLORS.ink} />
          )}
          <Text style={styles.signOutButtonText}>Sign Out</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          style={[styles.deleteLinkBtn, isBusy && styles.buttonDisabled]}
          disabled={isBusy}
          onPress={() =>
            confirmDialog(
              "Delete account permanently?",
              "Permanently deletes your account, connections, and household pin if no other family members remain. This cannot be undone.",
              "Delete Account",
              () => void runDeleteAccount(),
            )
          }
        >
          {busyAction === "delete" ? (
            <ActivityIndicator size="small" color={COLORS.danger} />
          ) : null}
          <Text style={styles.deleteLinkText}>Delete Account</Text>
        </Pressable>

        <View style={styles.legalLinksRow}>
          <Pressable
            onPress={() => void openLegalUrl(privacyUrl, "Privacy Policy", setErrorMessage)}
          >
            <Text style={styles.legalLink}>Privacy Policy</Text>
          </Pressable>
          <Text style={styles.legalDivider}>·</Text>
          <Pressable
            onPress={() => void openLegalUrl(termsUrl, "Terms of Service", setErrorMessage)}
          >
            <Text style={styles.legalLink}>Terms of Service</Text>
          </Pressable>
        </View>
      </View>
    </SheetScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  scrollContent: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.lg,
    gap: SPACING.lg,
  },
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    color: COLORS.white,
    fontSize: 18,
    fontWeight: "700",
  },
  summaryTitleCol: {
    flex: 1,
    gap: 3,
  },
  summaryNameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  emptyBlockedText: {
    fontSize: 12,
    color: COLORS.subtle,
  },
  blockedEmptyPad: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 2,
  },
  blockedList: {
    gap: 0,
  },
  blockedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  blockedInfo: {
    flex: 1,
    gap: 1,
  },
  blockedName: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.ink,
  },
  blockedMeta: {
    fontSize: 11,
    color: COLORS.subtle,
  },
  unblockBtn: {
    backgroundColor: COLORS.primaryBg,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    minWidth: 68,
    alignItems: "center",
  },
  unblockBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.primary,
  },
  householdTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.ink,
  },
  locationSummary: {
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.muted,
  },
  statusPill: {
    backgroundColor: COLORS.primaryTint,
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  statusPillAmber: {
    backgroundColor: COLORS.amberTint,
  },
  statusPillDanger: {
    backgroundColor: COLORS.dangerBg,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.primaryTextDark,
  },
  statusPillTextAmber: {
    color: COLORS.amberDark,
  },
  statusPillTextDanger: {
    color: COLORS.danger,
  },
  badgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  badgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.primaryBg,
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  badgePillAmber: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.amberBorder,
  },
  badgePillSecondary: {
    backgroundColor: COLORS.secondaryBg,
    borderColor: COLORS.secondaryBorder,
  },
  badgePillSky: {
    backgroundColor: COLORS.skyBg,
    borderColor: COLORS.skyBg,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.primary,
  },
  badgePillTextAmber: {
    color: COLORS.amberDark,
  },
  badgePillTextSecondary: {
    color: COLORS.secondaryTextDark,
  },
  badgePillTextSky: {
    color: COLORS.sky,
  },
  trustHint: {
    fontSize: 11,
    color: COLORS.subtle,
  },
  section: {
    gap: 6,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.7,
    color: COLORS.subtle,
    paddingHorizontal: 2,
  },
  groupCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  settingTextCol: {
    flex: 1,
    gap: 2,
  },
  settingTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.ink,
  },
  inlineActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primaryBg,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    minWidth: 50,
    alignItems: "center",
  },
  inlineActionText: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.primary,
  },
  hometownEditorBox: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 8,
  },
  hometownInput: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    fontSize: 13,
    color: COLORS.ink,
  },
  hometownResults: {
    gap: 4,
  },
  hometownOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hometownOptionName: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.ink,
  },
  hometownOptionMeta: {
    fontSize: 10,
    fontWeight: "600",
    color: COLORS.subtle,
    textTransform: "capitalize",
  },
  locationNotice: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.primary,
    paddingHorizontal: 4,
  },
  settingSub: {
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.subtle,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginHorizontal: 14,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  profileHeaderCardPressed: {
    backgroundColor: COLORS.surfaceAlt,
  },
  avatarWrap: {
    position: "relative",
  },
  avatarEditBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
  },
  listIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  listIconWhatsapp: {
    backgroundColor: COLORS.whatsappTint,
  },
  listIconTeal: {
    backgroundColor: COLORS.primaryTint,
  },
  listTextCol: {
    flex: 1,
    gap: 1,
  },
  inviteNotice: {
    fontSize: 11,
    color: COLORS.whatsappDark,
    paddingHorizontal: 4,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    backgroundColor: COLORS.dangerBg,
    borderRadius: RADII.md,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.danger,
  },
  footer: {
    gap: 12,
    marginTop: 2,
  },
  signOutButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.surfaceAlt,
    paddingVertical: 13,
    borderRadius: RADII.md,
  },
  signOutButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.ink,
  },
  deleteLinkBtn: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  deleteLinkText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.danger,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  legalLinksRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: SPACING.sm,
    marginTop: 2,
  },
  legalLink: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.primary,
    textDecorationLine: "underline",
  },
  legalDivider: {
    fontSize: 12,
    color: COLORS.placeholder,
  },
});
