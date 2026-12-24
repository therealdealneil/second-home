import AsyncStorage from "@react-native-async-storage/async-storage";
import { ExpoPushTokenSchema, NotificationDeepLinkPayloadSchema } from "@second-home/shared";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import type { useRouter } from "expo-router";
import { Platform } from "react-native";
import { getSupabaseClient } from "./supabase";

const REGISTERED_TOKEN_STORAGE_KEY = "@second-home/registered-push-token";
const PENDING_DELETE_STORAGE_KEY = "@second-home/pending-push-token-deletes";
const UNREGISTER_TIMEOUT_MS = 2_500;

type PersistedPushRegistration = {
  userId: string;
  token: string;
};

let registeredPushToken: PersistedPushRegistration | null = null;
let pendingRegistration: Promise<string | null> | null = null;
let pendingUnregistration: Promise<void> | null = null;
let registrationGeneration = 0;
let handlerConfigured = false;

async function persistRegisteredToken(reg: PersistedPushRegistration): Promise<void> {
  registeredPushToken = reg;
  await AsyncStorage.setItem(REGISTERED_TOKEN_STORAGE_KEY, JSON.stringify(reg)).catch(
    () => undefined,
  );
}

async function readPersistedToken(userId: string): Promise<string | null> {
  if (registeredPushToken?.userId === userId) {
    return registeredPushToken.token;
  }
  try {
    const raw = await AsyncStorage.getItem(REGISTERED_TOKEN_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedPushRegistration>;
    if (parsed.userId === userId && typeof parsed.token === "string" && parsed.token.length > 0) {
      registeredPushToken = { userId: parsed.userId, token: parsed.token };
      return parsed.token;
    }
  } catch {
    // Ignore malformed persisted token metadata
  }
  return null;
}

async function clearPersistedToken(userId: string): Promise<void> {
  if (registeredPushToken?.userId === userId) {
    registeredPushToken = null;
  }
  await AsyncStorage.removeItem(REGISTERED_TOKEN_STORAGE_KEY).catch(() => undefined);
}

async function queuePendingDelete(entry: PersistedPushRegistration): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_DELETE_STORAGE_KEY);
    const list: PersistedPushRegistration[] = raw
      ? (JSON.parse(raw) as PersistedPushRegistration[])
      : [];
    const exists = list.some((item) => item.userId === entry.userId && item.token === entry.token);
    if (!exists) {
      list.push(entry);
      await AsyncStorage.setItem(PENDING_DELETE_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore storage errors on best-effort cleanup queue
  }
}

async function clearPendingDeleteForToken(userId: string, token: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_DELETE_STORAGE_KEY);
    if (!raw) {
      return;
    }
    const list = JSON.parse(raw) as PersistedPushRegistration[];
    if (!Array.isArray(list)) {
      return;
    }
    const remaining = list.filter((item) => !(item.userId === userId && item.token === token));
    if (remaining.length === 0) {
      await AsyncStorage.removeItem(PENDING_DELETE_STORAGE_KEY).catch(() => undefined);
    } else if (remaining.length !== list.length) {
      await AsyncStorage.setItem(PENDING_DELETE_STORAGE_KEY, JSON.stringify(remaining)).catch(
        () => undefined,
      );
    }
  } catch {
    // Ignore storage parse errors
  }
}

export async function hasPersistedPushTokenForUser(userId: string): Promise<boolean> {
  const token = await readPersistedToken(userId);
  return token !== null;
}

export async function flushPendingPushTokenDeletes(userId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return;
  }
  try {
    const raw = await AsyncStorage.getItem(PENDING_DELETE_STORAGE_KEY);
    if (!raw) {
      return;
    }
    const list = JSON.parse(raw) as PersistedPushRegistration[];
    if (!Array.isArray(list) || list.length === 0) {
      return;
    }
    const remaining: PersistedPushRegistration[] = [];
    for (const item of list) {
      if (item.userId !== userId) {
        remaining.push(item);
        continue;
      }
      const { error } = await supabase
        .from("device_push_tokens")
        .delete()
        .eq("user_id", item.userId)
        .eq("expo_push_token", item.token);
      if (error) {
        remaining.push(item);
      }
    }
    if (remaining.length === 0) {
      await AsyncStorage.removeItem(PENDING_DELETE_STORAGE_KEY).catch(() => undefined);
    } else {
      await AsyncStorage.setItem(PENDING_DELETE_STORAGE_KEY, JSON.stringify(remaining)).catch(
        () => undefined,
      );
    }
  } catch {
    // Ignore storage parse errors
  }
}

export function configureForegroundNotifications(): void {
  if (handlerConfigured || Platform.OS === "web") {
    return;
  }
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function registerForPushNotificationsAsync(
  userId: string,
  options?: { promptIfUndetermined?: boolean },
): Promise<string | null> {
  if (Platform.OS === "web" || !Device.isDevice) {
    return null;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return null;
  }

  const myGen = registrationGeneration;
  if (pendingUnregistration) {
    await pendingUnregistration.catch(() => undefined);
    if (myGen !== registrationGeneration) {
      return null;
    }
  }

  const run = (async (): Promise<string | null> => {
    try {
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("default", {
          name: "Community Alerts",
          // AndroidImportance.DEFAULT = 3
          importance: 3,
        });
      }

      const existing = await Notifications.getPermissionsAsync();
      let finalStatus = existing.status;
      if (finalStatus !== "granted" && options?.promptIfUndetermined) {
        const requested = await Notifications.requestPermissionsAsync();
        finalStatus = requested.status;
      }
      if (finalStatus !== "granted") {
        return null;
      }

      const projectId =
        (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
          ?.projectId ?? Constants.easConfig?.projectId;
      if (!projectId) {
        return null;
      }

      const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
      const parsedToken = ExpoPushTokenSchema.safeParse(tokenResult.data);
      if (!parsedToken.success || myGen !== registrationGeneration) {
        return null;
      }

      const { data: authData } = await supabase.auth
        .getUser()
        .catch(() => ({ data: { user: null } }));
      if (authData.user?.id !== userId || myGen !== registrationGeneration) {
        return null;
      }

      const platform = Platform.OS === "ios" ? "ios" : "android";
      const { error } = await supabase.rpc("register_device_push_token", {
        p_expo_push_token: parsedToken.data,
        p_platform: platform,
      });

      if (error) {
        return null;
      }

      await clearPendingDeleteForToken(userId, parsedToken.data);

      if (myGen !== registrationGeneration) {
        // Logout/unregistration started while upsert was in-flight; remove the stale row.
        try {
          const { error: deleteErr } = await supabase
            .from("device_push_tokens")
            .delete()
            .eq("user_id", userId)
            .eq("expo_push_token", parsedToken.data);
          if (deleteErr) {
            await queuePendingDelete({ userId, token: parsedToken.data });
          }
        } catch {
          await queuePendingDelete({ userId, token: parsedToken.data });
        }
        return null;
      }

      await persistRegisteredToken({ userId, token: parsedToken.data });
      return parsedToken.data;
    } catch {
      return null;
    }
  })();

  pendingRegistration = run;
  try {
    return await run;
  } finally {
    if (pendingRegistration === run) {
      pendingRegistration = null;
    }
  }
}

export async function unregisterPushTokenAsync(userId: string): Promise<void> {
  registrationGeneration += 1;
  const run = (async () => {
    const supabase = getSupabaseClient();
    const tokenToDelete = await readPersistedToken(userId);

    const doCleanup = async (signal: AbortSignal, isTimedOut: () => boolean) => {
      if (pendingRegistration) {
        await pendingRegistration.catch(() => null);
      }
      if (isTimedOut()) {
        return;
      }

      const resolvedToken = tokenToDelete ?? (await readPersistedToken(userId));
      if (!resolvedToken || isTimedOut()) {
        return;
      }

      await clearPersistedToken(userId);

      if (!supabase) {
        await queuePendingDelete({ userId, token: resolvedToken });
        return;
      }

      const { error } = await supabase
        .from("device_push_tokens")
        .delete()
        .eq("user_id", userId)
        .eq("expo_push_token", resolvedToken)
        .abortSignal(signal);

      if (error || isTimedOut()) {
        await queuePendingDelete({ userId, token: resolvedToken });
      }
    };

    const controller = new AbortController();
    let timedOut = false;
    const timeoutPromise = new Promise<void>((resolve) => {
      setTimeout(() => {
        timedOut = true;
        controller.abort();
        if (tokenToDelete) {
          void queuePendingDelete({ userId, token: tokenToDelete });
        }
        resolve();
      }, UNREGISTER_TIMEOUT_MS);
    });

    await Promise.race([
      doCleanup(controller.signal, () => timedOut).catch(() => undefined),
      timeoutPromise,
    ]);
  })();

  pendingUnregistration = run;
  try {
    await run;
  } finally {
    if (pendingUnregistration === run) {
      pendingUnregistration = null;
    }
  }
}

function handleNotificationResponse(
  router: ReturnType<typeof useRouter>,
  response: Notifications.NotificationResponse,
): void {
  const rawData = response.notification.request.content.data;
  const parsed = NotificationDeepLinkPayloadSchema.safeParse(rawData);
  if (!parsed.success) {
    return;
  }
  const payload = parsed.data;
  if (payload.type === "connection_request") {
    router.push({ pathname: "/connections", params: { tab: "requests" } });
    return;
  }
  if (payload.householdId) {
    router.push({
      pathname: "/household/[id]",
      params: { id: payload.householdId },
    });
  }
}

export function subscribeToNotificationResponses(router: ReturnType<typeof useRouter>): () => void {
  if (Platform.OS === "web") {
    return () => undefined;
  }

  let handledIdentifier: string | null = null;
  let cancelled = false;

  const processResponse = (response: Notifications.NotificationResponse | null) => {
    if (!response || cancelled) {
      return;
    }
    const identifier = response.notification.request.identifier;
    if (identifier && identifier === handledIdentifier) {
      return;
    }
    handledIdentifier = identifier ?? null;
    handleNotificationResponse(router, response);
  };

  const maybeLastResponse = Notifications as {
    getLastNotificationResponse?: () => Notifications.NotificationResponse | null;
    getLastNotificationResponseAsync?: () => Promise<Notifications.NotificationResponse | null>;
  };
  if (typeof maybeLastResponse.getLastNotificationResponse === "function") {
    processResponse(maybeLastResponse.getLastNotificationResponse());
  } else if (typeof maybeLastResponse.getLastNotificationResponseAsync === "function") {
    void maybeLastResponse
      .getLastNotificationResponseAsync()
      .then(processResponse)
      .catch(() => undefined);
  }

  const sub = Notifications.addNotificationResponseReceivedListener(processResponse);

  return () => {
    cancelled = true;
    sub.remove();
  };
}
