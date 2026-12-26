import BottomSheet, {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
} from "@gorhom/bottom-sheet";
import { useRouter } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import { dismissOrReturnHome } from "@/lib/navigation";
import { COLORS, RADII } from "@/theme/tokens";

const AppBottomSheetContext = createContext<(() => void) | null>(null);

/**
 * Returns a callback that animates the enclosing `AppBottomSheet` closed
 * before dismissing the route. Falls back to `dismissOrReturnHome(router)`
 * if called outside an `AppBottomSheet`.
 */
export function useAppBottomSheetClose(): () => void {
  const router = useRouter();
  const closeFromContext = useContext(AppBottomSheetContext);
  return useCallback(() => {
    if (closeFromContext) {
      closeFromContext();
      return;
    }
    dismissOrReturnHome(router);
  }, [closeFromContext, router]);
}

export type AppBottomSheetProps = {
  /** Percentage snap points, e.g. `["65%", "90%"]`. */
  snapPoints: readonly (string | number)[];
  /** Initial snap point index (default 0). */
  initialIndex?: number;
  /** First snap point index at which the backdrop dims (default 0). */
  dimFromIndex?: number;
  /** Allow swiping down past the lowest snap point to dismiss (default true). */
  enablePanDownToClose?: boolean;
  children: ReactNode;
};

/**
 * Shared JS-driven bottom sheet wrapper powered by `@gorhom/bottom-sheet`.
 *
 * Replaces `react-native-screens` Android `formSheet` so dragging anywhere on
 * the sheet, snapping between detents, and scrolling back up inside
 * `SheetScrollView` (`BottomSheetScrollView`) coordinate smoothly.
 */
export function AppBottomSheet({
  snapPoints,
  initialIndex = 0,
  dimFromIndex = 0,
  enablePanDownToClose = true,
  children,
}: AppBottomSheetProps) {
  const router = useRouter();
  const sheetRef = useRef<BottomSheet>(null);
  const dismissedRef = useRef(false);
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  const snapPointsKey = snapPoints.join("|");
  const stableSnapPoints = useMemo<(string | number)[]>(
    () =>
      snapPointsKey
        .split("|")
        .filter((p) => p.length > 0)
        .map((p) => {
          if (p.endsWith("%")) {
            return p;
          }
          const numeric = Number(p);
          return Number.isNaN(numeric) ? p : numeric;
        }),
    [snapPointsKey],
  );

  // Only allow swipe-down-to-close once settled at the lowest snap point so a
  // downward flick from an expanded detent stops at the resting height instead
  // of skipping past it and closing the drawer.
  const canPanDownToClose = enablePanDownToClose && currentIndex <= 0;

  const handleChange = useCallback((index: number) => {
    setCurrentIndex(index);
  }, []);

  const handleClose = useCallback(() => {
    if (dismissedRef.current) {
      return;
    }
    dismissedRef.current = true;
    dismissOrReturnHome(router);
  }, [router]);

  const requestClose = useCallback(() => {
    if (dismissedRef.current) {
      return;
    }
    if (sheetRef.current) {
      try {
        sheetRef.current.close();
        return;
      } catch {
        // Fall through to handleClose if imperative close is unavailable.
      }
    }
    handleClose();
  }, [handleClose]);

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={dimFromIndex - 1}
        appearsOnIndex={dimFromIndex}
        pressBehavior="close"
        opacity={0.35}
      />
    ),
    [dimFromIndex],
  );

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <BottomSheet
        ref={sheetRef}
        index={initialIndex}
        snapPoints={stableSnapPoints}
        enableDynamicSizing={false}
        enablePanDownToClose={canPanDownToClose}
        onChange={handleChange}
        onClose={handleClose}
        backdropComponent={renderBackdrop}
        backgroundStyle={styles.background}
        handleIndicatorStyle={styles.handleIndicator}
        keyboardBehavior="extend"
        keyboardBlurBehavior="restore"
        android_keyboardInputMode="adjustResize"
      >
        <AppBottomSheetContext.Provider value={requestClose}>
          {children}
        </AppBottomSheetContext.Provider>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "transparent",
  },
  background: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
  },
  handleIndicator: {
    backgroundColor: COLORS.borderStrong,
    width: 38,
    height: 4,
  },
});
