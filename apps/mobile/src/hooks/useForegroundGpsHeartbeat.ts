import {
  FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS,
  shouldSendForegroundHeartbeat,
  type GpsHeartbeatResponse,
} from "@second-home/shared";
import * as Location from "expo-location";
import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { sendLiveGpsHeartbeat } from "@/lib/api";

const FAILURE_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

type UseForegroundGpsHeartbeatOptions = {
  enabled: boolean;
  userId: string | null;
  onHeartbeatResult?: (result: GpsHeartbeatResponse) => void;
};

/**
 * Silently captures a foreground GPS fix on launch and app resume (without
 * prompting for permissions) and submits `gps-heartbeat` so returning users
 * can earn `Verified Local` (7-day span) and `Hometown Visit` badges.
 */
export function useForegroundGpsHeartbeat({
  enabled,
  userId,
  onHeartbeatResult,
}: UseForegroundGpsHeartbeatOptions): void {
  const inFlightRef = useRef(false);
  const inFlightUserIdRef = useRef<string | null>(null);
  const pendingRetryRef = useRef(false);
  const lastSuccessAtMsRef = useRef<number | null>(null);
  const lastFailureAtMsRef = useRef<number | null>(null);
  const activeUserIdRef = useRef<string | null>(userId);
  const enabledRef = useRef(enabled);
  const mountedRef = useRef(true);
  const appStateRef = useRef<string>(AppState.currentState ?? "active");
  const onResultRef = useRef(onHeartbeatResult);
  const maybeSendRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    onResultRef.current = onHeartbeatResult;
  }, [onHeartbeatResult]);

  useEffect(() => {
    enabledRef.current = enabled;
    if (!enabled) {
      pendingRetryRef.current = false;
    }
  }, [enabled]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (activeUserIdRef.current !== userId) {
      activeUserIdRef.current = userId;
      lastSuccessAtMsRef.current = null;
      lastFailureAtMsRef.current = null;
      pendingRetryRef.current = false;
    }
  }, [userId]);

  const isStillEligible = useCallback((targetUserId: string): boolean => {
    return (
      mountedRef.current &&
      enabledRef.current &&
      activeUserIdRef.current === targetUserId &&
      appStateRef.current === "active"
    );
  }, []);

  const maybeSendHeartbeat = useCallback(async () => {
    if (Platform.OS === "web" || !enabled || !userId || appStateRef.current !== "active") {
      return;
    }

    if (inFlightRef.current) {
      if (inFlightUserIdRef.current !== userId) {
        pendingRetryRef.current = true;
      }
      return;
    }

    const nowMs = Date.now();
    if (
      !shouldSendForegroundHeartbeat({
        lastSentAtMs: lastSuccessAtMsRef.current,
        nowMs,
        minIntervalMs: FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS,
      })
    ) {
      return;
    }

    if (
      !shouldSendForegroundHeartbeat({
        lastSentAtMs: lastFailureAtMsRef.current,
        nowMs,
        minIntervalMs: FAILURE_RETRY_COOLDOWN_MS,
      })
    ) {
      return;
    }

    const targetUserId = userId;
    inFlightRef.current = true;
    inFlightUserIdRef.current = targetUserId;
    pendingRetryRef.current = false;

    try {
      const permission = await Location.getForegroundPermissionsAsync();
      if (
        !isStillEligible(targetUserId) ||
        permission.status !== Location.PermissionStatus.GRANTED
      ) {
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (!isStillEligible(targetUserId)) {
        return;
      }

      const { latitude, longitude, accuracy } = position.coords;
      if (position.mocked === true || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return;
      }

      const result = await sendLiveGpsHeartbeat({
        lat: latitude,
        lng: longitude,
        accuracyMeters: typeof accuracy === "number" && Number.isFinite(accuracy) ? accuracy : null,
        mocked: position.mocked,
      });

      if (!mountedRef.current || !enabledRef.current || activeUserIdRef.current !== targetUserId) {
        return;
      }

      lastSuccessAtMsRef.current = Date.now();
      lastFailureAtMsRef.current = null;
      onResultRef.current?.(result);
    } catch {
      if (mountedRef.current && activeUserIdRef.current === targetUserId) {
        lastFailureAtMsRef.current = Date.now();
      }
    } finally {
      inFlightRef.current = false;
      inFlightUserIdRef.current = null;
      if (
        pendingRetryRef.current &&
        mountedRef.current &&
        enabledRef.current &&
        activeUserIdRef.current &&
        appStateRef.current === "active"
      ) {
        pendingRetryRef.current = false;
        void maybeSendRef.current?.();
      }
    }
  }, [enabled, isStillEligible, userId]);

  useEffect(() => {
    maybeSendRef.current = maybeSendHeartbeat;
  }, [maybeSendHeartbeat]);

  useEffect(() => {
    if (!enabled || !userId || Platform.OS === "web") {
      return;
    }

    void maybeSendHeartbeat();

    const subscription = AppState.addEventListener("change", (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if ((prevState === "background" || prevState === "inactive") && nextState === "active") {
        void maybeSendHeartbeat();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [enabled, maybeSendHeartbeat, userId]);
}
