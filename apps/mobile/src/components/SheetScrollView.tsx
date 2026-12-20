import type { ComponentProps } from "react";
import { ScrollView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Returns a bottom padding value that always clears the system navigation bar
 * (including Android 3-button and gesture bars) plus a comfortable visual buffer.
 */
export function useSheetBottomPadding(extraPadding = 20): number {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, 12) + extraPadding;
}

export type SheetScrollViewProps = ComponentProps<typeof ScrollView> & {
  /** Extra padding added on top of the safe-area bottom inset (default 20). */
  bottomPadding?: number;
  /** Whether to include bottom safe-area inset in paddingBottom (default true). */
  includeSafeAreaBottom?: boolean;
};

/**
 * Scroll container for `formSheet` modal screens.
 *
 * Uses `react-native-gesture-handler`'s `ScrollView` with `nestedScrollEnabled`
 * so vertical scrolling coordinates properly with native bottom-sheet drag
 * gestures, and always reserves bottom safe-area inset space unless disabled
 * (e.g. when a sticky footer below the scroll view already handles it).
 */
export function SheetScrollView({
  bottomPadding = 20,
  includeSafeAreaBottom = true,
  contentContainerStyle,
  keyboardShouldPersistTaps = "handled",
  nestedScrollEnabled = true,
  showsVerticalScrollIndicator = false,
  ...rest
}: SheetScrollViewProps) {
  const safeAreaBottomPadding = useSheetBottomPadding(bottomPadding);
  const resolvedBottomPadding = includeSafeAreaBottom ? safeAreaBottomPadding : bottomPadding;

  return (
    <ScrollView
      {...rest}
      nestedScrollEnabled={nestedScrollEnabled}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      contentContainerStyle={[contentContainerStyle, { paddingBottom: resolvedBottomPadding }]}
    />
  );
}
