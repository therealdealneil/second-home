import { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import type { ComponentProps } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Returns a bottom padding value that always clears the system navigation bar
 * (including Android 3-button and gesture bars) plus a comfortable visual buffer.
 */
export function useSheetBottomPadding(extraPadding = 20): number {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, 12) + extraPadding;
}

export type SheetScrollViewProps = ComponentProps<typeof BottomSheetScrollView> & {
  /** Extra padding added on top of the safe-area bottom inset (default 20). */
  bottomPadding?: number;
  /** Whether to include bottom safe-area inset in paddingBottom (default true). */
  includeSafeAreaBottom?: boolean;
};

/**
 * Scroll container for `AppBottomSheet` screens.
 *
 * Wraps `BottomSheetScrollView` from `@gorhom/bottom-sheet` so vertical
 * scrolling coordinates seamlessly with drag-to-expand and drag-to-dismiss
 * gestures on both Android and iOS, and always reserves bottom safe-area inset
 * space unless disabled (e.g. when a sticky footer below handles it).
 */
export function SheetScrollView({
  bottomPadding = 20,
  includeSafeAreaBottom = true,
  contentContainerStyle,
  keyboardShouldPersistTaps = "handled",
  showsVerticalScrollIndicator = false,
  ...rest
}: SheetScrollViewProps) {
  const safeAreaBottomPadding = useSheetBottomPadding(bottomPadding);
  const resolvedBottomPadding = includeSafeAreaBottom ? safeAreaBottomPadding : bottomPadding;

  return (
    <BottomSheetScrollView
      {...rest}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      contentContainerStyle={[contentContainerStyle, { paddingBottom: resolvedBottomPadding }]}
    />
  );
}
