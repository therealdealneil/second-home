import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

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
        <Ionicons name="cloud-offline-outline" size={16} color="#B91C1C" />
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
      <ActivityIndicator size="small" color="#0F766E" />
      <Text style={styles.loadingText}>{loadingLabel}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  loadingText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  retryBtn: {
    backgroundColor: "#B91C1C",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  retryBtnText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
});
