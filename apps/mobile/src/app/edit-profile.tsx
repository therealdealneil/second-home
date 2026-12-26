import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  AGE_BRACKETS,
  AGE_BRACKET_LABELS,
  ALMA_MATER_MAX_LENGTH,
  BIO_MAX_LENGTH,
  DISPLAY_LABEL_MAX_LENGTH,
  FIRST_NAME_MAX_LENGTH,
  LIFE_STAGES,
  LIFE_STAGE_LABELS,
  MAX_USER_INTERESTS,
  ONBOARDING_INTERESTS,
  PROFESSION_FIELDS,
  PROFESSION_FIELD_LABELS,
  YEARS_IN_METRO,
  YEARS_IN_METRO_LABELS,
  extractOAuthAvatarUrl,
  extractOwnedAvatarStoragePath,
  validateProfileUpdate,
  type AgeBracket,
  type LifeStage,
  type ProfessionField,
  type YearsInMetro,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { AppBottomSheet } from "@/components/AppBottomSheet";
import { MemberAvatar } from "@/components/MemberAvatar";
import { SheetHeader } from "@/components/SheetHeader";
import { SheetScrollView } from "@/components/SheetScrollView";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { fetchCurrentUserProfileAndHousehold } from "@/lib/api";
import {
  pickAndPrepareAvatar,
  removeOwnedStorageAvatar,
  removeStoragePath,
  uploadPreparedAvatar,
} from "@/lib/avatarUpload";
import { dismissOrReturnHome } from "@/lib/navigation";
import { useAppFlow, type MyHouseholdSummary, type MyProfileSummary } from "@/state/AppFlowContext";
import { COLORS } from "@/theme/tokens";

type EditProfileFormProps = {
  userId: string;
  myProfile: MyProfileSummary;
  myHousehold: MyHouseholdSummary | null;
  oauthAvatarUrl: string | null;
  isOffline: boolean;
  onBusyChange?: (busy: boolean) => void;
  onSave: (input: Parameters<ReturnType<typeof useAppFlow>["updateMyProfile"]>[0]) => Promise<void>;
  onClose: () => void;
};

function EditProfileForm({
  userId,
  myProfile,
  myHousehold,
  oauthAvatarUrl,
  isOffline,
  onBusyChange,
  onSave,
  onClose,
}: EditProfileFormProps) {
  const initialAvatarUrlRef = useRef<string | null>(myProfile.avatarUrl);
  const stagedStoragePathRef = useRef<string | null>(null);
  const indeterminateSaveRef = useRef(false);
  const savedRef = useRef(false);
  const isMountedRef = useRef(true);
  const isUploadingRef = useRef(false);
  const isSavingRef = useRef(false);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(myProfile.avatarUrl);
  const [firstName, setFirstName] = useState(myProfile.firstName);
  const [bio, setBio] = useState(myProfile.bio ?? "");
  const [ageBracket, setAgeBracket] = useState<AgeBracket | null>(myProfile.ageBracket);
  const [yearsInMetro, setYearsInMetro] = useState<YearsInMetro | null>(myProfile.yearsInMetro);
  const [professionField, setProfessionField] = useState<ProfessionField | null>(
    myProfile.professionField,
  );
  const [almaMater, setAlmaMater] = useState(myProfile.almaMater ?? "");
  const [interests, setInterests] = useState<string[]>(myProfile.interests);
  const [displayLabel, setDisplayLabel] = useState(myHousehold?.displayLabel ?? "");
  const [lifeStage, setLifeStage] = useState<LifeStage | null>(myHousehold?.lifeStage ?? null);

  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange?.(isUploading || isSaving);
  }, [isSaving, isUploading, onBusyChange]);

  const interestOptions = useMemo(() => {
    const merged: string[] = [...ONBOARDING_INTERESTS];
    for (const item of myProfile.interests) {
      if (!merged.includes(item)) {
        merged.push(item);
      }
    }
    return merged;
  }, [myProfile.interests]);

  async function removeStagedPathIfUnused(path: string, shouldReconcile: boolean) {
    if (!shouldReconcile) {
      await removeStoragePath(path);
      return;
    }
    try {
      const current = await fetchCurrentUserProfileAndHousehold(userId);
      const persistedPath = extractOwnedAvatarStoragePath(current?.profile.avatar_url, userId);
      if (persistedPath === path) {
        return;
      }
      await removeStoragePath(path);
    } catch {
      // Preserve the staged object when persistence cannot be verified.
    }
  }

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      onBusyChange?.(false);
      const stagedPath = stagedStoragePathRef.current;
      // Only remove staged uploads here when no save is in flight; handleSave owns cleanup on failure.
      if (stagedPath && !savedRef.current && !isSavingRef.current) {
        const shouldReconcile = indeterminateSaveRef.current;
        stagedStoragePathRef.current = null;
        indeterminateSaveRef.current = false;
        void removeStagedPathIfUnused(stagedPath, shouldReconcile);
      }
    };
  }, [onBusyChange, userId]);

  async function discardStagedUpload() {
    const prevStaged = stagedStoragePathRef.current;
    if (prevStaged) {
      const shouldReconcile = indeterminateSaveRef.current;
      stagedStoragePathRef.current = null;
      indeterminateSaveRef.current = false;
      await removeStagedPathIfUnused(prevStaged, shouldReconcile);
    }
  }

  async function handlePickPhoto(source: "library" | "camera") {
    if (isUploadingRef.current || isSavingRef.current) {
      return;
    }
    if (isOffline) {
      setErrorMessage("You're offline. Reconnect to upload a new photo.");
      return;
    }
    isUploadingRef.current = true;
    setIsUploading(true);
    setErrorMessage(null);
    setPhotoStatus(null);
    try {
      const prepared = await pickAndPrepareAvatar(source);
      if (!prepared) {
        return;
      }
      const uploaded = await uploadPreparedAvatar({
        userId,
        arrayBuffer: prepared.arrayBuffer,
      });
      if (!isMountedRef.current) {
        await removeStoragePath(uploaded.storagePath);
        return;
      }
      const supersededPath = stagedStoragePathRef.current;
      const shouldReconcileSuperseded = indeterminateSaveRef.current;
      stagedStoragePathRef.current = uploaded.storagePath;
      indeterminateSaveRef.current = false;
      setAvatarUrl(uploaded.publicUrl);
      setPhotoStatus("Photo ready — tap Save Changes to publish.");
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (supersededPath && supersededPath !== uploaded.storagePath) {
        void removeStagedPathIfUnused(supersededPath, shouldReconcileSuperseded);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : "Unable to update photo right now.");
      }
    } finally {
      isUploadingRef.current = false;
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  }

  function handleUseOAuthPhoto() {
    if (!oauthAvatarUrl || isUploadingRef.current || isSavingRef.current) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void discardStagedUpload();
    setAvatarUrl(oauthAvatarUrl);
    setErrorMessage(null);
    setPhotoStatus("Using Google photo — tap Save Changes to publish.");
  }

  function handleRemovePhoto() {
    if (isUploadingRef.current || isSavingRef.current) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void discardStagedUpload();
    setAvatarUrl(null);
    setErrorMessage(null);
    setPhotoStatus("Photo removed — tap Save Changes to apply.");
  }

  function toggleInterest(item: string) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setErrorMessage(null);
    if (interests.includes(item)) {
      setInterests((prev) => prev.filter((x) => x !== item));
      return;
    }
    if (interests.length >= MAX_USER_INTERESTS) {
      setErrorMessage(`Select up to ${MAX_USER_INTERESTS} interests.`);
      return;
    }
    setInterests((prev) => [...prev, item]);
  }

  async function handleSave() {
    if (isSavingRef.current || isUploadingRef.current) {
      return;
    }
    if (isOffline) {
      setErrorMessage("You're offline. Reconnect to save profile changes.");
      return;
    }

    const validated = validateProfileUpdate({
      firstName,
      avatarUrl,
      ageBracket,
      interests,
      bio,
      yearsInMetro,
      professionField,
      almaMater,
      updateHousehold: myProfile.isHouseholdAdmin,
      displayLabel: myProfile.isHouseholdAdmin ? displayLabel : null,
      lifeStage: myProfile.isHouseholdAdmin ? lifeStage : null,
    });

    if (!validated.ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setErrorMessage(validated.error);
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await onSave(validated.data);
      savedRef.current = true;
      indeterminateSaveRef.current = false;
      stagedStoragePathRef.current = null;
      const previousAvatarUrl = initialAvatarUrlRef.current;
      if (previousAvatarUrl && previousAvatarUrl !== validated.data.avatarUrl) {
        void removeOwnedStorageAvatar(previousAvatarUrl, userId);
      }
      if (isMountedRef.current) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onClose();
      }
    } catch (err) {
      if (stagedStoragePathRef.current) {
        indeterminateSaveRef.current = true;
      }
      if (isMountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : "Unable to save profile right now.");
      } else {
        const orphanedPath = stagedStoragePathRef.current;
        if (orphanedPath) {
          const shouldReconcile = indeterminateSaveRef.current;
          stagedStoragePathRef.current = null;
          indeterminateSaveRef.current = false;
          void removeStagedPathIfUnused(orphanedPath, shouldReconcile);
        }
      }
    } finally {
      isSavingRef.current = false;
      if (isMountedRef.current) {
        setIsSaving(false);
      }
    }
  }

  const isBusy = isUploading || isSaving;

  return (
    <SheetScrollView
      style={styles.container}
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={styles.scrollContent}
      bottomPadding={24}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextCol}>
          <Text style={styles.eyebrow}>PROFILE &amp; ROOTS</Text>
          <Text style={styles.title}>Edit Profile &amp; Photo</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          style={[styles.closeIconBtn, isBusy && styles.buttonDisabled]}
          disabled={isBusy}
          onPress={onClose}
        >
          <Ionicons name="close" size={20} color={COLORS.muted} />
        </Pressable>
      </View>

      <View style={styles.photoCard}>
        <MemberAvatar
          firstName={firstName.trim() || myProfile.firstName}
          avatarUrl={avatarUrl}
          size={72}
          backgroundColor={COLORS.primary}
          textStyle={styles.avatarInitial}
        />
        <View style={styles.photoControlsCol}>
          <View style={styles.photoButtonsRow}>
            <Pressable
              accessibilityRole="button"
              style={[styles.photoBtn, isBusy && styles.buttonDisabled]}
              disabled={isBusy}
              onPress={() => void handlePickPhoto("library")}
            >
              {isUploading ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Ionicons name="images-outline" size={15} color={COLORS.primary} />
              )}
              <Text style={styles.photoBtnText}>Choose Photo</Text>
            </Pressable>

            {Platform.OS !== "web" ? (
              <Pressable
                accessibilityRole="button"
                style={[styles.photoBtn, isBusy && styles.buttonDisabled]}
                disabled={isBusy}
                onPress={() => void handlePickPhoto("camera")}
              >
                <Ionicons name="camera-outline" size={15} color={COLORS.primary} />
                <Text style={styles.photoBtnText}>Take Photo</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.photoButtonsRow}>
            {oauthAvatarUrl && avatarUrl !== oauthAvatarUrl ? (
              <Pressable
                accessibilityRole="button"
                style={[styles.photoLinkBtn, isBusy && styles.buttonDisabled]}
                disabled={isBusy}
                onPress={handleUseOAuthPhoto}
              >
                <Ionicons name="logo-google" size={13} color={COLORS.ink} />
                <Text style={styles.photoLinkBtnText}>Use Google Photo</Text>
              </Pressable>
            ) : null}

            {avatarUrl ? (
              <Pressable
                accessibilityRole="button"
                style={[
                  styles.photoLinkBtn,
                  styles.photoRemoveBtn,
                  isBusy && styles.buttonDisabled,
                ]}
                disabled={isBusy}
                onPress={handleRemovePhoto}
              >
                <Ionicons name="trash-outline" size={13} color={COLORS.danger} />
                <Text style={styles.photoRemoveBtnText}>Remove Photo</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.privacyHint}>Location metadata is stripped before upload.</Text>
          {photoStatus ? <Text style={styles.photoStatusText}>{photoStatus}</Text> : null}
        </View>
      </View>

      {errorMessage ? (
        <View style={styles.errorBanner} accessibilityLiveRegion="polite">
          <Ionicons name="warning" size={15} color={COLORS.danger} />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.label}>First Name</Text>
        <BottomSheetTextInput
          style={styles.input}
          value={firstName}
          onChangeText={(txt) => {
            setFirstName(txt);
            setErrorMessage(null);
          }}
          placeholder="Your first name"
          placeholderTextColor={COLORS.placeholder}
          maxLength={FIRST_NAME_MAX_LENGTH}
          editable={!isBusy}
        />
      </View>

      <View style={styles.section}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>Short Bio (optional)</Text>
          <Text style={styles.counterText}>
            {bio.length}/{BIO_MAX_LENGTH}
          </Text>
        </View>
        <BottomSheetTextInput
          style={[styles.input, styles.bioInput]}
          value={bio}
          onChangeText={(txt) => {
            setBio(txt);
            setErrorMessage(null);
          }}
          placeholder="Say a bit about your family, hobbies, or San Antonio favorites..."
          placeholderTextColor={COLORS.placeholder}
          multiline
          maxLength={BIO_MAX_LENGTH}
          editable={!isBusy}
        />
        <Text style={styles.helperText}>Links and phone numbers are blocked.</Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Age Bracket</Text>
        <View style={styles.pillsRow}>
          {AGE_BRACKETS.map((value) => {
            const active = ageBracket === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.pill, active && styles.pillActive]}
                disabled={isBusy}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setAgeBracket((prev) => (prev === value ? null : value));
                }}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {AGE_BRACKET_LABELS[value]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Years in San Antonio</Text>
        <View style={styles.pillsRow}>
          {YEARS_IN_METRO.map((value) => {
            const active = yearsInMetro === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.pill, active && styles.pillActive]}
                disabled={isBusy}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setYearsInMetro((prev) => (prev === value ? null : value));
                }}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {YEARS_IN_METRO_LABELS[value]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Profession / Field</Text>
        <View style={styles.pillsRow}>
          {PROFESSION_FIELDS.map((value) => {
            const active = professionField === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.pill, active && styles.pillActive]}
                disabled={isBusy}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setProfessionField((prev) => (prev === value ? null : value));
                }}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {PROFESSION_FIELD_LABELS[value]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>Gujarat School / College (optional)</Text>
          <Text style={styles.counterText}>
            {almaMater.length}/{ALMA_MATER_MAX_LENGTH}
          </Text>
        </View>
        <BottomSheetTextInput
          style={styles.input}
          value={almaMater}
          onChangeText={(txt) => {
            setAlmaMater(txt);
            setErrorMessage(null);
          }}
          placeholder="e.g., MSU Baroda, Nirma University, UTSA"
          placeholderTextColor={COLORS.placeholder}
          maxLength={ALMA_MATER_MAX_LENGTH}
          editable={!isBusy}
        />
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Interests (up to {MAX_USER_INTERESTS})</Text>
        <View style={styles.pillsRow}>
          {interestOptions.map((item) => {
            const active = interests.includes(item);
            return (
              <Pressable
                key={item}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                style={[styles.pill, active && styles.pillActive]}
                disabled={isBusy}
                onPress={() => toggleInterest(item)}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>{item}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.householdCard}>
        <Text style={styles.eyebrow}>HOUSEHOLD DETAILS</Text>
        {myProfile.isHouseholdAdmin ? (
          <>
            <View style={styles.section}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Household Name (optional)</Text>
                <Text style={styles.counterText}>
                  {displayLabel.length}/{DISPLAY_LABEL_MAX_LENGTH}
                </Text>
              </View>
              <BottomSheetTextInput
                style={styles.input}
                value={displayLabel}
                onChangeText={(txt) => {
                  setDisplayLabel(txt);
                  setErrorMessage(null);
                }}
                placeholder="e.g., Patel Family"
                placeholderTextColor={COLORS.placeholder}
                maxLength={DISPLAY_LABEL_MAX_LENGTH}
                editable={!isBusy}
              />
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Life Stage</Text>
              <View style={styles.pillsRow}>
                {LIFE_STAGES.map((value) => {
                  const active = lifeStage === value;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[styles.pill, active && styles.pillActive]}
                      disabled={isBusy}
                      onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setLifeStage((prev) => (prev === value ? null : value));
                      }}
                    >
                      <Text style={[styles.pillText, active && styles.pillTextActive]}>
                        {LIFE_STAGE_LABELS[value]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </>
        ) : (
          <View style={styles.readOnlyHousehold}>
            <Text style={styles.readOnlyValue}>
              {myHousehold?.displayLabel || "Unnamed Household"}
              {myHousehold?.lifeStage ? ` · ${LIFE_STAGE_LABELS[myHousehold.lifeStage]}` : ""}
            </Text>
            <Text style={styles.helperText}>Managed by your household admin.</Text>
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        style={[styles.saveBtn, isBusy && styles.buttonDisabled]}
        disabled={isBusy}
        onPress={() => void handleSave()}
      >
        {isSaving ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.saveBtnText}>Save Changes</Text>
        )}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        style={[styles.cancelBtn, isBusy && styles.buttonDisabled]}
        disabled={isBusy}
        onPress={onClose}
      >
        <Text style={styles.cancelBtnText}>Cancel</Text>
      </Pressable>
    </SheetScrollView>
  );
}

export default function EditProfileSheet() {
  const router = useRouter();
  const { isOffline } = useNetworkStatus();
  const { state, isHydrated, authSession, accountStatus, myProfile, myHousehold, updateMyProfile } =
    useAppFlow();
  const [isFormBusy, setIsFormBusy] = useState(false);

  if (!isHydrated) {
    return null;
  }

  if (!state.isAuthenticated || !authSession?.user) {
    return <Redirect href="/" />;
  }

  const canEdit = (accountStatus === "active" || accountStatus === "paused") && Boolean(myProfile);
  if (!canEdit || !myProfile) {
    return (
      <AppBottomSheet snapPoints={["45%", "65%"]}>
        <SheetScrollView
          style={styles.container}
          contentContainerStyle={styles.scrollContent}
          bottomPadding={20}
        >
          <SheetHeader
            eyebrow="PROFILE & ROOTS"
            title="Profile editing unavailable"
            onClose={() => dismissOrReturnHome(router)}
          />
          <Text style={styles.helperText}>
            Your profile must be active and loaded before you can edit your details or upload a
            photo.
          </Text>
        </SheetScrollView>
      </AppBottomSheet>
    );
  }

  const oauthAvatarUrl = extractOAuthAvatarUrl(
    authSession.user.user_metadata as Record<string, unknown> | undefined,
  );

  return (
    <AppBottomSheet snapPoints={["85%", "94%"]} enablePanDownToClose={!isFormBusy}>
      <EditProfileForm
        key={authSession.user.id}
        userId={authSession.user.id}
        myProfile={myProfile}
        myHousehold={myHousehold}
        oauthAvatarUrl={oauthAvatarUrl}
        isOffline={isOffline}
        onBusyChange={setIsFormBusy}
        onSave={updateMyProfile}
        onClose={() => dismissOrReturnHome(router)}
      />
    </AppBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerTextCol: {
    flex: 1,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: COLORS.primary,
  },
  title: {
    fontSize: 21,
    fontWeight: "700",
    color: COLORS.ink,
  },
  closeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  photoCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatarInitial: {
    fontSize: 28,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  photoControlsCol: {
    flex: 1,
    gap: 8,
  },
  photoButtonsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  photoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.primaryBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  photoBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.primary,
  },
  photoLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  photoLinkBtnText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.ink,
  },
  photoRemoveBtn: {
    borderColor: COLORS.dangerBorder,
    backgroundColor: COLORS.dangerBg,
  },
  photoRemoveBtnText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.danger,
  },
  privacyHint: {
    fontSize: 11,
    color: COLORS.subtle,
  },
  photoStatusText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.primary,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.danger,
  },
  section: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.inkTertiary,
  },
  counterText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.subtle,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
  },
  bioInput: {
    minHeight: 74,
    textAlignVertical: "top",
  },
  helperText: {
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.subtle,
  },
  pillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pill: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pillActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  pillText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
  pillTextActive: {
    color: "#FFFFFF",
  },
  householdCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  readOnlyHousehold: {
    gap: 4,
  },
  readOnlyValue: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.ink,
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  cancelBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
  },
  cancelBtnText: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "600",
  },
  buttonDisabled: {
    opacity: 0.65,
  },
});
