import AsyncStorage from "@react-native-async-storage/async-storage";
import { ExpoPushTokenSchema, NotificationDeepLinkPayloadSchema } from "@second-home/shared";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import type { useRouter } from "expo-router";
import { Platform } from "react-native";
import { getSupabaseClient } from "./supabase";

const REGISTERED_TOKEN_STORAGE_KEY = "@second-home/registered-push-token";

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

export async function registerForPushNotificationsAsync(userId: string): Promise<string | null> {
  if (Platform.OS === "web" || !Device.isDevice) {
    return null;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return null;
  }

  if (pendingUnregistration) {
    await pendingUnregistration.catch(() => undefined);
  }

  const myGen = registrationGeneration;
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
      if (finalStatus !== "granted") {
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

      const platform = Platform.OS === "ios" ? "ios" : "android";
      const { error } = await supabase.from("device_push_tokens").upsert(
        {
          user_id: userId,
          expo_push_token: parsedToken.data,
          platform,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,expo_push_token" },
      );

      if (error) {
        return null;
      }

      if (myGen !== registrationGeneration) {
        // Logout/unregistration started while upsert was in-flight; remove the stale row.
        await supabase
          .from("device_push_tokens")
          .delete()
          .eq("user_id", userId)
          .eq("expo_push_token", parsedToken.data);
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
    if (pendingRegistration) {
      await pendingRegistration.catch(() => null);
    }

    const supabase = getSupabaseClient();
    const tokenToDelete = await readPersistedToken(userId);
    if (!supabase || !tokenToDelete) {
      return;
    }

    const { error } = await supabase
      .from("device_push_tokens")
      .delete()
      .eq("user_id", userId)
      .eq("expo_push_token", tokenToDelete);

    if (error) {
      throw new Error(error.message);
    }

    await clearPersistedToken(userId);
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
    router.push("/requests");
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
