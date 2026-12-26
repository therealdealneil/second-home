import { Ionicons } from "@expo/vector-icons";
import { buildHouseholdInviteWhatsappUrl } from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { COLORS, RADII, TYPOGRAPHY } from "@/theme/tokens";

type HouseholdCreatedCardProps = {
  inviteCode: string;
  onDone: () => void;
  onAddPhotoAndBio?: () => void;
};

export function HouseholdCreatedCard({
  inviteCode,
  onDone,
  onAddPhotoAndBio,
}: HouseholdCreatedCardProps) {
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);

  async function handleInviteFamily() {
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
    <View style={styles.card}>
      <View style={styles.badge}>
        <Ionicons name="checkmark-circle" size={14} color={COLORS.secondary} />
        <Text style={styles.badgeText}>HOUSEHOLD PIN LIVE</Text>
      </View>

      <Text style={styles.title}>Your household pin is live!</Text>
      <Text style={styles.body}>
        Share this invite with your spouse or family at the same San Antonio address so you share
        one privacy pin and match both hometowns.
      </Text>

      <Pressable style={styles.whatsappButton} onPress={() => void handleInviteFamily()}>
        <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
        <Text style={styles.whatsappButtonText}>Add Spouse / Family in Your Home</Text>
      </Pressable>

      {inviteStatus ? (
        <Text accessibilityLiveRegion="polite" style={styles.statusText}>
          {inviteStatus}
        </Text>
      ) : null}

      {onAddPhotoAndBio ? (
        <Pressable
          style={styles.secondaryButton}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onAddPhotoAndBio();
          }}
        >
          <Ionicons name="person-circle-outline" size={17} color={COLORS.primary} />
          <Text style={styles.secondaryButtonText}>Add Photo &amp; Bio</Text>
        </Pressable>
      ) : null}

      <Pressable
        style={styles.exploreButton}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onDone();
        }}
      >
        <Text style={styles.exploreButtonText}>Explore Neighbors</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.hudCardStrong,
    borderRadius: 22,
    padding: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    backgroundColor: COLORS.secondaryBg,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.7,
    color: COLORS.secondaryTextDark,
  },
  title: {
    ...TYPOGRAPHY.cardTitle,
    color: COLORS.ink,
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.muted,
  },
  whatsappButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.whatsapp,
    borderRadius: RADII.pill,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  whatsappButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.white,
    flexShrink: 1,
    textAlign: "center",
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.muted,
  },
  exploreButton: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.pill,
    paddingVertical: 13,
    alignItems: "center",
  },
  exploreButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.white,
  },
  secondaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.primaryBg,
    borderRadius: RADII.pill,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.primary,
  },
});
