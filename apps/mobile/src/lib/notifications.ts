import { ExpoPushTokenSchema, NotificationDeepLinkPayloadSchema } from "@second-home/shared";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import type { useRouter } from "expo-router";
import { Platform } from "react-native";
import { getSupabaseClient } from "./supabase";

let registeredPushToken: string | null = null;
let handlerConfigured = false;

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
    if (!parsedToken.success) {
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

    registeredPushToken = parsedToken.data;
    return parsedToken.data;
  } catch {
    return null;
  }
}

export async function unregisterPushTokenAsync(userId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase || !registeredPushToken) {
    registeredPushToken = null;
    return;
  }
  const tokenToDelete = registeredPushToken;
  registeredPushToken = null;
  await supabase
    .from("device_push_tokens")
    .delete()
    .eq("user_id", userId)
    .eq("expo_push_token", tokenToDelete);
}

export function subscribeToNotificationResponses(router: ReturnType<typeof useRouter>): () => void {
  if (Platform.OS === "web") {
    return () => undefined;
  }

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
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
  });

  return () => {
    sub.remove();
  };
}
