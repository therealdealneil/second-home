import { Ionicons } from "@expo/vector-icons";
import type { LiveConnectionRecord } from "@second-home/shared";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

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
          <Ionicons name="ribbon" size={16} color="#B45309" />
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
          <Ionicons name="close" size={16} color="#92400E" />
        </Pressable>
      </View>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <View style={styles.actionsRow}>
        <Pressable
          accessibilityRole="button"
          style={[styles.vouchBtn, isSubmitting && styles.btnDisabled]}
          disabled={isSubmitting}
          onPress={() => onVouch(candidate.counterpartUserId)}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.vouchBtnText}>Vouch for {candidate.counterpartFirstName}</Text>
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={styles.laterBtn}
          disabled={isSubmitting}
          onPress={() => onDismiss(candidate.counterpartUserId)}
        >
          <Text style={styles.laterBtnText}>Later</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFBEB",
    borderRadius: 16,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: "#FDE68A",
    shadowColor: "#0F172A",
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
    backgroundColor: "#FEF3C7",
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
    color: "#78350F",
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    color: "#92400E",
  },
  closeBtn: {
    padding: 2,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  vouchBtn: {
    flex: 1,
    backgroundColor: "#D97706",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.7,
  },
  vouchBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  laterBtn: {
    backgroundColor: "#FEF3C7",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  laterBtnText: {
    color: "#92400E",
    fontSize: 12,
    fontWeight: "600",
  },
});
