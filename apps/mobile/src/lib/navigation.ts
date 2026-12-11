import { Alert, Linking, Platform } from "react-native";

type DismissibleRouter = {
  canDismiss: () => boolean;
  dismiss: () => void;
  replace: (href: "/") => void;
};

/**
 * Dismisses a modal/formSheet back to the map, or replaces the stack with `/`
 * when launched directly onto a sheet route via Universal/App Link cold start.
 */
export function dismissOrReturnHome(router: DismissibleRouter): void {
  if (router.canDismiss()) {
    router.dismiss();
  } else {
    router.replace("/");
  }
}

export async function openLegalUrl(
  url: string,
  label: string,
  onErrorNotice?: (message: string) => void,
): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    const message = `Unable to open ${label} automatically. Visit or copy: ${url}`;
    onErrorNotice?.(message);
    if (Platform.OS !== "web") {
      Alert.alert(`Open ${label}`, message, [
        { text: "Retry", onPress: () => void openLegalUrl(url, label, onErrorNotice) },
        { text: "OK", style: "cancel" },
      ]);
    }
  }
}
