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
import { SheetScrollView } from "@/components/SheetScrollView";
import { fetchBlockedHouseholds } from "@/lib/api";
import { clearStoredAppleAttestKey } from "@/lib/attestation";
import { openLegalUrl } from "@/lib/navigation";
import { getSupabaseClient } from "@/lib/supabase";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { useAppFlow } from "@/state/AppFlowContext";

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
    setWhatsappAlertsOptIn,
    updateMyHometown,
    updateHouseholdLocation,
    unblockHousehold,
    signOut,
    deleteAccount,
  } = useAppFlow();
  const [busyAction, setBusyAction] = useState<
    "sign_out" | "delete" | "alerts" | "unblock" | "hometown" | "location" | null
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

  const statusLabel = !isPhoneVerified
    ? "Phone Verification Pending"
    : accountStatus === "suspended"
      ? "Account Blocked (Suspended)"
      : accountStatus === "quarantined"
        ? "Account Blocked (Under Review)"
        : state.isGhostMode || accountStatus === "paused"
          ? "Ghost Mode (Pin Paused)"
          : accountStatus === "pending_household"
            ? "Pending Household Setup"
            : accountStatus === "active"
              ? "Active"
              : "Status Unresolved";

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

  return (
    <SheetScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      bottomPadding={16}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Your Account</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          style={[styles.closeIconBtn, isBusy && styles.buttonDisabled]}
          disabled={isBusy}
          onPress={closeSheet}
        >
          <Ionicons name="close" size={20} color="#475569" />
        </Pressable>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Status</Text>
          <View style={styles.statusPill}>
            <Text style={styles.statusPillText}>{statusLabel}</Text>
          </View>
        </View>

        {myProfile ? (
          <Pressable
            accessibilityRole={canEditProfile ? "button" : undefined}
            accessibilityLabel={canEditProfile ? "Edit profile and photo" : undefined}
            disabled={!canEditProfile || isBusy}
            style={({ pressed }) => [
              styles.profileHeaderCard,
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
              <MemberAvatar
                firstName={myProfile.firstName}
                avatarUrl={myProfile.avatarUrl}
                size={48}
                backgroundColor="#0F766E"
                textStyle={styles.profileAvatarInitial}
              />
              {canEditProfile ? (
                <View style={styles.avatarEditBadge}>
                  <Ionicons name="camera" size={10} color="#FFFFFF" />
                </View>
              ) : null}
            </View>
            <View style={styles.profileHeaderText}>
              <Text style={styles.profileHeaderName}>{myProfile.firstName}</Text>
              <Text style={styles.profileHeaderBio} numberOfLines={2}>
                {myProfile.bio?.trim() || "Add a photo & short bio so neighbors recognize you"}
              </Text>
            </View>
            {canEditProfile ? (
              <View style={styles.profileEditAffordance}>
                <Text style={styles.profileEditAffordanceText}>Edit</Text>
                <Ionicons name="chevron-forward" size={16} color="#0F766E" />
              </View>
            ) : null}
          </Pressable>
        ) : null}

        <View style={styles.row}>
          <Text style={styles.rowLabel}>WhatsApp Phone</Text>
          <View style={styles.verifiedRow}>
            <Ionicons
              name={isPhoneVerified ? "checkmark-circle" : "time-outline"}
              size={15}
              color={isPhoneVerified ? "#0F766E" : "#B45309"}
            />
            <Text style={styles.rowValue}>
              {isPhoneVerified ? "Verified (private)" : "Pending verification"}
            </Text>
          </View>
        </View>

        <View style={styles.row}>
          <View style={styles.locationLabelCol}>
            <Text style={styles.rowLabel}>San Antonio Area</Text>
            {myHousehold && !myHousehold.isHouseholdAdmin ? (
              <Text style={styles.alertSub}>Managed by household admin</Text>
            ) : null}
          </View>
          <View style={styles.locationValueCol}>
            <Text style={styles.rowValue}>
              {state.confirmedNeighborhood?.label ?? "Not confirmed"}
            </Text>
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
                  <ActivityIndicator size="small" color="#0F766E" />
                ) : (
                  <Text style={styles.inlineActionText}>Update via GPS</Text>
                )}
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.row}>
          <Text style={styles.rowLabel}>Gujarat Origin</Text>
          <View style={styles.locationValueCol}>
            <Text style={styles.rowValue}>
              {state.selectedOrigin?.displayName ?? "Not selected"}
            </Text>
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
        </View>

        {isEditingHometown ? (
          <View style={styles.hometownEditorBox}>
            <BottomSheetTextInput
              accessibilityLabel="Search Gujarat hometown"
              style={styles.hometownInput}
              value={hometownQuery}
              onChangeText={setHometownQuery}
              placeholder="Search city, taluka, or district..."
              placeholderTextColor="#94A3B8"
              editable={!isBusy}
              autoCorrect={false}
            />
            {busyAction === "hometown" ? (
              <ActivityIndicator size="small" color="#0F766E" />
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
            <Text style={styles.alertSub}>
              Changing your hometown resets the Hometown Visit badge (7-day cooldown after the first
              24 hours).
            </Text>
          </View>
        ) : null}

        {locationNotice ? <Text style={styles.locationNotice}>{locationNotice}</Text> : null}

        {myHousehold ? (
          <>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Trust Badges</Text>
              <View style={styles.trustBadgesWrap}>
                {myHousehold.isVerifiedLocal ? (
                  <View style={styles.verifiedBadgePill}>
                    <Ionicons name="shield-checkmark" size={12} color="#0F766E" />
                    <Text style={styles.verifiedBadgePillText}>Verified Local</Text>
                  </View>
                ) : (
                  <Text style={styles.trustPendingText}>
                    Unverified — check in over 7 days in San Antonio
                  </Text>
                )}
                {myHousehold.isHometownVisitVerified ? (
                  <View style={styles.hometownVisitBadgePill}>
                    <Ionicons name="airplane" size={12} color="#0369A1" />
                    <Text style={styles.hometownVisitBadgePillText}>Hometown Visit</Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.row}>
              <View style={styles.alertCol}>
                <Text style={styles.rowLabel}>WhatsApp Match Alerts</Text>
                <Text style={styles.alertSub}>
                  Alert on WhatsApp when district neighbors join within 10 mi
                </Text>
              </View>
              <Switch
                accessibilityLabel="WhatsApp Match Alerts"
                disabled={isBusy}
                value={myHousehold.whatsappAlertsOptIn}
                trackColor={{ false: "#CBD5E1", true: "#0F766E" }}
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
          </>
        ) : null}
      </View>

      <View style={styles.quickActionsCol}>
        {myHousehold?.inviteCode ? (
          <Pressable
            accessibilityRole="button"
            style={styles.inviteBtn}
            onPress={() => {
              const code = myHousehold.inviteCode;
              if (!code) return;
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              void openWhatsappUrl(buildHouseholdInviteWhatsappUrl(code)).then((opened) => {
                setInviteNotice(
                  opened ? "WhatsApp invite opened." : `WhatsApp unavailable — share code: ${code}`,
                );
              });
            }}
          >
            <Ionicons name="logo-whatsapp" size={17} color="#15803D" />
            <Text style={styles.inviteBtnText}>Invite Family · {myHousehold.inviteCode}</Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          style={styles.shareCardBtn}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/hometown-card");
          }}
        >
          <Ionicons name="share-social-outline" size={17} color="#0F766E" />
          <Text style={styles.shareCardBtnText}>Share Hometown Card</Text>
        </Pressable>

        {inviteNotice ? <Text style={styles.inviteNotice}>{inviteNotice}</Text> : null}
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.sectionTitle}>Blocked Families</Text>
          {isLoadingBlocked ? (
            <ActivityIndicator size="small" color="#0F766E" />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh blocked families"
              hitSlop={6}
              disabled={isBusy}
              onPress={() => void loadBlockedHouseholds()}
            >
              <Ionicons name="refresh" size={16} color="#475569" />
            </Pressable>
          )}
        </View>
        {blockedError ? (
          <Text style={styles.trustPendingText}>{blockedError}</Text>
        ) : blockedHouseholds.length === 0 && !isLoadingBlocked ? (
          <Text style={styles.emptyBlockedText}>You haven&apos;t blocked any families.</Text>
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
                      <ActivityIndicator size="small" color="#0F766E" />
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

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <Ionicons name="warning" size={16} color="#B91C1C" />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      <View style={styles.accountActionsRow}>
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
            <ActivityIndicator size="small" color="#0F172A" />
          ) : (
            <Ionicons name="log-out-outline" size={17} color="#0F172A" />
          )}
          <Text
            style={styles.signOutButtonText}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            Sign Out
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          style={[styles.deleteButton, isBusy && styles.buttonDisabled]}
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
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
          )}
          <Text
            style={styles.deleteButtonText}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            Delete Account
          </Text>
        </Pressable>
      </View>

      <View style={styles.legalLinksRow}>
        <Pressable onPress={() => void openLegalUrl(privacyUrl, "Privacy Policy", setErrorMessage)}>
          <Text style={styles.legalLink}>Privacy Policy</Text>
        </Pressable>
        <Text style={styles.legalDivider}>·</Text>
        <Pressable onPress={() => void openLegalUrl(termsUrl, "Terms of Service", setErrorMessage)}>
          <Text style={styles.legalLink}>Terms of Service</Text>
        </Pressable>
      </View>
    </SheetScrollView>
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
    gap: 12,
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
  card: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  rowLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  emptyBlockedText: {
    fontSize: 12,
    color: "#64748B",
  },
  blockedList: {
    gap: 8,
  },
  blockedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  blockedInfo: {
    flex: 1,
    gap: 1,
  },
  blockedName: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  blockedMeta: {
    fontSize: 11,
    color: "#64748B",
  },
  unblockBtn: {
    backgroundColor: "#F0FDFA",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "#99F6E4",
    minWidth: 68,
    alignItems: "center",
  },
  unblockBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F766E",
  },
  rowValue: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
    flexShrink: 1,
    textAlign: "right",
  },
  verifiedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  alertCol: {
    flex: 1,
    gap: 2,
  },
  alertSub: {
    fontSize: 11,
    color: "#64748B",
    lineHeight: 15,
  },
  locationLabelCol: {
    gap: 2,
  },
  locationValueCol: {
    alignItems: "flex-end",
    gap: 4,
    flexShrink: 1,
  },
  inlineActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "#F0FDFA",
    borderWidth: 1,
    borderColor: "#99F6E4",
    minWidth: 50,
    alignItems: "center",
  },
  inlineActionText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F766E",
  },
  hometownEditorBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  hometownInput: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    fontSize: 13,
    color: "#0F172A",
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
    backgroundColor: "#F8FAFC",
  },
  hometownOptionName: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#0F172A",
  },
  hometownOptionMeta: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748B",
    textTransform: "capitalize",
  },
  locationNotice: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F766E",
  },
  statusPill: {
    backgroundColor: "#CCFBF1",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#115E59",
  },
  trustBadgesWrap: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 6,
  },
  verifiedBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#CCFBF1",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  verifiedBadgePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F766E",
  },
  hometownVisitBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#E0F2FE",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  hometownVisitBadgePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0369A1",
  },
  trustPendingText: {
    fontSize: 11,
    color: "#64748B",
    textAlign: "right",
    flexShrink: 1,
  },
  quickActionsCol: {
    gap: 8,
  },
  profileHeaderCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  profileHeaderCardPressed: {
    backgroundColor: "#F1F5F9",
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
    backgroundColor: "#0F766E",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  profileAvatarInitial: {
    fontSize: 18,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  profileHeaderText: {
    flex: 1,
    gap: 2,
  },
  profileHeaderName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  profileHeaderBio: {
    fontSize: 12,
    lineHeight: 17,
    color: "#475569",
  },
  profileEditAffordance: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 4,
  },
  profileEditAffordanceText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F766E",
  },
  inviteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#DCFCE7",
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#86EFAC",
  },
  inviteBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#15803D",
  },
  inviteNotice: {
    fontSize: 11,
    color: "#166534",
    textAlign: "center",
  },
  shareCardBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#CCFBF1",
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#5EEAD4",
  },
  shareCardBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F766E",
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
  accountActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  signOutButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#F1F5F9",
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  signOutButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  deleteButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#B91C1C",
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  deleteButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  legalLinksRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  legalLink: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F766E",
    textDecorationLine: "underline",
  },
  legalDivider: {
    fontSize: 12,
    color: "#94A3B8",
  },
});
