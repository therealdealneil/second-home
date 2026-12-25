import { Ionicons } from "@expo/vector-icons";
import {
  AGE_BRACKETS,
  AGE_BRACKET_LABELS,
  LIFE_STAGES,
  LIFE_STAGE_LABELS,
  ONBOARDING_INTERESTS,
  buildHouseholdInviteWhatsappUrl,
  type AgeBracket,
  type LifeStage,
  type OnboardingInterest,
  type PersonalizationDraft,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { MemberAvatar } from "@/components/MemberAvatar";

type PersonalizeCardProps = {
  initialDraft: PersonalizationDraft;
  pendingInviteCode: string | null;
  inviteCode?: string | null;
  firstName?: string;
  oauthAvatarUrl?: string | null;
  isSubmitting?: boolean;
  submitError?: string | null;
  onComplete: (
    draft?: PersonalizationDraft,
    whatsappAlertsOptIn?: boolean,
    avatarUrl?: string | null,
  ) => void;
};

export function PersonalizeCard({
  initialDraft,
  pendingInviteCode,
  inviteCode = null,
  firstName = "Neighbor",
  oauthAvatarUrl = null,
  isSubmitting = false,
  submitError = null,
  onComplete,
}: PersonalizeCardProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [ageBracket, setAgeBracket] = useState<AgeBracket | null>(initialDraft.ageBracket);
  const [lifeStage, setLifeStage] = useState<LifeStage | null>(initialDraft.lifeStage);
  const [interests, setInterests] = useState<OnboardingInterest[]>(initialDraft.interests);
  const [interestNotice, setInterestNotice] = useState<string | null>(null);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [whatsappAlertsOptIn, setWhatsappAlertsOptIn] = useState(false);
  const [useOAuthPhoto, setUseOAuthPhoto] = useState(true);
  const selectedAvatarUrl = oauthAvatarUrl && useOAuthPhoto ? oauthAvatarUrl : null;

  function toggleInterest(item: OnboardingInterest) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (interests.includes(item)) {
      setInterestNotice(null);
      setInterests(interests.filter((x) => x !== item));
      return;
    }
    if (interests.length >= 3) {
      const removed = interests[0];
      setInterestNotice(`Replaced ${removed} with ${item} (up to 3 interests).`);
      setInterests([...interests.slice(1), item]);
      return;
    }
    setInterestNotice(null);
    setInterests([...interests, item]);
  }

  async function handleInviteFamily() {
    if (!inviteCode) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const url = buildHouseholdInviteWhatsappUrl(inviteCode);
    const opened = await openWhatsappUrl(url);
    setInviteStatus(
      opened
        ? "WhatsApp invite opened."
        : `WhatsApp unavailable — share invite code: ${inviteCode}`,
    );
  }

  return (
    <View style={[styles.card, { maxHeight: Math.max(320, Math.round(windowHeight * 0.62)) }]}>
      <Text style={styles.eyebrow}>3-SECOND PERSONALIZATION · SKIPPABLE</Text>
      <Text style={styles.title}>Help neighbors know your household</Text>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {pendingInviteCode ? (
          <View style={styles.linkedBanner}>
            <Ionicons name="people" size={14} color="#0F766E" />
            <Text style={styles.linkedBannerText}>
              Linked to household invite {pendingInviteCode}
            </Text>
          </View>
        ) : null}

        <Text style={styles.sectionLabel}>Age Bracket</Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Age Bracket"
          style={styles.pillsRow}
        >
          {AGE_BRACKETS.map((value) => {
            const active = ageBracket === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={`Age Bracket: ${AGE_BRACKET_LABELS[value]}`}
                accessibilityState={{ checked: active }}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setAgeBracket(value);
                }}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {AGE_BRACKET_LABELS[value]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Life Stage</Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Life Stage"
          style={styles.pillsRow}
        >
          {LIFE_STAGES.map((value) => {
            const active = lifeStage === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={`Life Stage: ${LIFE_STAGE_LABELS[value]}`}
                accessibilityState={{ checked: active }}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setLifeStage(value);
                }}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {LIFE_STAGE_LABELS[value]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Interests (up to 3)</Text>
        <View style={styles.pillsRow}>
          {ONBOARDING_INTERESTS.map((value) => {
            const active = interests.includes(value);
            return (
              <Pressable
                key={value}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => toggleInterest(value)}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>{value}</Text>
              </Pressable>
            );
          })}
        </View>
        {interestNotice ? (
          <Text style={styles.inviteStatus} accessibilityLiveRegion="polite">
            {interestNotice}
          </Text>
        ) : null}

        {!pendingInviteCode && inviteCode ? (
          <Pressable style={styles.whatsappInviteButton} onPress={() => void handleInviteFamily()}>
            <Ionicons name="logo-whatsapp" size={16} color="#15803D" />
            <Text style={styles.whatsappInviteText}>Add Spouse / Family in Your Home</Text>
          </Pressable>
        ) : !pendingInviteCode ? (
          <Text style={styles.inviteStatus}>
            Right after saving, you&apos;ll get a 1-tap WhatsApp link to invite your spouse or
            family in your home.
          </Text>
        ) : null}

        {inviteStatus ? <Text style={styles.inviteStatus}>{inviteStatus}</Text> : null}

        <View style={styles.alertOptInRow}>
          <View style={styles.alertOptInTextCol}>
            <Text style={styles.alertOptInTitle}>WhatsApp Match Alerts</Text>
            <Text style={styles.alertOptInSub}>
              Get a WhatsApp alert when someone from your Gujarat district joins within 10 mi.
            </Text>
          </View>
          <Switch
            accessibilityLabel="WhatsApp Match Alerts"
            disabled={isSubmitting}
            value={whatsappAlertsOptIn}
            onValueChange={setWhatsappAlertsOptIn}
            trackColor={{ false: "#CBD5E1", true: "#0F766E" }}
          />
        </View>

        {oauthAvatarUrl ? (
          <View style={styles.oauthPhotoRow}>
            <MemberAvatar
              firstName={firstName}
              avatarUrl={selectedAvatarUrl}
              size={40}
              backgroundColor="#0F766E"
              textStyle={styles.oauthPhotoInitial}
            />
            <View style={styles.alertOptInTextCol}>
              <Text style={styles.alertOptInTitle}>Use Google profile photo</Text>
              <Text style={styles.alertOptInSub}>
                Helps neighbors recognize you. You can change or remove it anytime.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Use Google profile photo"
              disabled={isSubmitting}
              value={useOAuthPhoto}
              onValueChange={setUseOAuthPhoto}
              trackColor={{ false: "#CBD5E1", true: "#0F766E" }}
            />
          </View>
        ) : null}
      </ScrollView>

      {submitError ? (
        <Text accessibilityLiveRegion="polite" style={styles.errorText}>
          {submitError}
        </Text>
      ) : null}

      <View style={styles.actionsRow}>
        <Pressable
          style={[styles.primaryButton, isSubmitting && styles.buttonDisabled]}
          disabled={isSubmitting}
          onPress={() => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onComplete(
              { ageBracket, lifeStage, interests },
              whatsappAlertsOptIn,
              selectedAvatarUrl,
            );
          }}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryButtonText}>Save &amp; Explore Map</Text>
          )}
        </Pressable>
        <Pressable
          style={[styles.secondaryButton, isSubmitting && styles.buttonDisabled]}
          disabled={isSubmitting}
          onPress={() => onComplete(undefined, whatsappAlertsOptIn, selectedAvatarUrl)}
        >
          <Text style={styles.secondaryButtonText}>Skip</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "rgba(255, 255, 255, 0.97)",
    borderRadius: 22,
    padding: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: "#0F766E",
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
  },
  scrollContent: {
    gap: 8,
    paddingBottom: 4,
  },
  linkedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F0FDFA",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: "#CCFBF1",
  },
  linkedBannerText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F766E",
  },
  sectionLabel: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
  },
  pillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
  },
  pillActive: {
    backgroundColor: "#0F766E",
  },
  pillText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  pillTextActive: {
    color: "#FFFFFF",
  },
  whatsappInviteButton: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#DCFCE7",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  whatsappInviteText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#15803D",
  },
  inviteStatus: {
    fontSize: 11,
    color: "#475569",
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  alertOptInRow: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  alertOptInTextCol: {
    flex: 1,
    gap: 2,
  },
  alertOptInTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
  },
  alertOptInSub: {
    fontSize: 11,
    lineHeight: 15,
    color: "#475569",
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
  primaryButton: {
    flex: 1,
    backgroundColor: "#0F766E",
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: "center",
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryButton: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: "center",
  },
  secondaryButtonText: {
    color: "#0F172A",
    fontSize: 14,
    fontWeight: "600",
  },
  oauthPhotoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  oauthPhotoInitial: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
