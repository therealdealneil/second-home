import { Ionicons } from "@expo/vector-icons";
import type { LiveConnectionRecord } from "@second-home/shared";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { COLORS, RADII } from "@/theme/tokens";

type VouchPromptBannerProps = {
  candidate: LiveConnectionRecord;
  isSubmitting: boolean;
  errorMessage: string | null;
  onVouch: (userId: string) => void;
  onDismiss: (userId: string) => void;
  onOpenHousehold?: (householdId: string) => void;
};

export function VouchPromptBanner({
  candidate,
  isSubmitting,
  errorMessage,
  onVouch,
  onDismiss,
  onOpenHousehold,
}: VouchPromptBannerProps) {
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="ribbon" size={16} color={COLORS.amber} />
        </View>
        <Pressable
          style={styles.copyCol}
          disabled={!onOpenHousehold || isSubmitting}
          onPress={() => onOpenHousehold?.(candidate.counterpartHouseholdId)}
        >
          <Text style={styles.title}>Did you connect with {candidate.counterpartFirstName}?</Text>
          <Text style={styles.subtitle}>
            Vouch that they&apos;re genuinely from {candidate.counterpartHometownDistrict}.
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Dismiss vouch prompt for ${candidate.counterpartFirstName}`}
          hitSlop={8}
          disabled={isSubmitting}
          onPress={() => onDismiss(candidate.counterpartUserId)}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={16} color={COLORS.amberDark} />
        </Pressable>
      </View>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <Pressable
        accessibilityRole="button"
        style={[styles.vouchBtn, isSubmitting && styles.btnDisabled]}
        disabled={isSubmitting}
        onPress={() => onVouch(candidate.counterpartUserId)}
      >
        {isSubmitting ? (
          <ActivityIndicator size="small" color={COLORS.white} />
        ) : (
          <Text style={styles.vouchBtnText}>Vouch for {candidate.counterpartFirstName}</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.amberBg,
    borderRadius: RADII.xl,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.amberTint,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  copyCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.amberDeep,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.amberDark,
  },
  closeBtn: {
    padding: 2,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.danger,
  },
  vouchBtn: {
    backgroundColor: COLORS.saffron,
    borderRadius: RADII.pill,
    paddingVertical: 9,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.7,
  },
  vouchBtnText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "700",
  },
});
