import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { useEffect, useState } from "react";

function isStateOffline(state: NetInfoState): boolean {
  return state.isConnected === false || state.isInternetReachable === false;
}

/**
 * Tracks network connectivity defensively using NetInfo.
 * Defaults to online (false) while status is unknown to avoid false-positive banners on cold start.
 */
export function useNetworkStatus(): { isOffline: boolean } {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    try {
      void NetInfo.fetch()
        .then((state) => {
          if (active) {
            setIsOffline(isStateOffline(state));
          }
        })
        .catch(() => undefined);

      unsubscribe = NetInfo.addEventListener((state) => {
        if (active) {
          setIsOffline(isStateOffline(state));
        }
      });
    } catch {
      // Defensive fallback if native NetInfo module is unavailable in the runtime.
    }

    return () => {
      active = false;
      try {
        unsubscribe?.();
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, []);

  return { isOffline };
}
