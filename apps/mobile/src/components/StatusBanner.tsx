import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { COLORS, RADII } from "@/theme/tokens";

type StatusBannerProps = {
  loading?: boolean;
  loadingLabel?: string;
  error?: string | null;
  onRetry?: () => void;
};

export function StatusBanner({
  loading = false,
  loadingLabel = "Loading...",
  error = null,
  onRetry,
}: StatusBannerProps) {
  if (!loading && !error) {
    return null;
  }

  if (error) {
    return (
      <View style={styles.errorBox}>
        <Ionicons name="cloud-offline-outline" size={16} color={COLORS.danger} />
        <Text style={styles.errorText}>{error}</Text>
        {onRetry ? (
          <Pressable style={styles.retryBtn} onPress={onRetry}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.loadingBox}>
      <ActivityIndicator size="small" color={COLORS.primary} />
      <Text style={styles.loadingText}>{loadingLabel}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.hudCard,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.danger,
  },
  retryBtn: {
    backgroundColor: COLORS.danger,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  retryBtnText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: "700",
  },
});
