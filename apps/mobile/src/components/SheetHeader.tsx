import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { COLORS, RADII, SPACING, TYPOGRAPHY } from "@/theme/tokens";

export type SheetHeaderProps = {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  closeLabel?: string;
  rightActions?: ReactNode;
  leftBadge?: ReactNode;
};

export function SheetHeader({
  title,
  eyebrow,
  onClose,
  closeDisabled = false,
  closeLabel = "Close",
  rightActions,
  leftBadge,
}: SheetHeaderProps) {
  const hasTopRow = Boolean(eyebrow || leftBadge);

  return (
    <View style={styles.container}>
      {hasTopRow ? (
        <View style={styles.topRow}>
          <View style={styles.topMeta}>
            {leftBadge ?? (eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null)}
          </View>
          <View style={styles.actions}>
            {rightActions}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              hitSlop={8}
              disabled={closeDisabled}
              style={[styles.closeButton, closeDisabled && styles.closeButtonDisabled]}
              onPress={onClose}
            >
              <Ionicons name="close" size={20} color={COLORS.muted} />
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.titleRow}>
        <Text style={styles.title}>{title}</Text>
        {!hasTopRow ? (
          <View style={styles.actions}>
            {rightActions}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              hitSlop={8}
              disabled={closeDisabled}
              style={[styles.closeButton, closeDisabled && styles.closeButtonDisabled]}
              onPress={onClose}
            >
              <Ionicons name="close" size={20} color={COLORS.muted} />
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 4,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
  },
  topMeta: {
    flex: 1,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
  },
  eyebrow: {
    ...TYPOGRAPHY.eyebrow,
    color: COLORS.primary,
  },
  title: {
    flex: 1,
    ...TYPOGRAPHY.sheetTitle,
    color: COLORS.ink,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  closeButtonDisabled: {
    opacity: 0.6,
  },
});
