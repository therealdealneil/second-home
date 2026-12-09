import { createClient } from "jsr:@supabase/supabase-js@2";

export type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: "default";
};

export type MatchAlertRecipient = {
  user_id: string;
  first_name: string;
  phone_e164: string;
  whatsapp_alerts_opt_in: boolean;
  hometown_district: string;
  neighborhood_name: string;
};

export async function sendExpoPushMessages(
  messages: readonly ExpoPushMessage[],
  expoAccessToken?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (messages.length === 0) {
    return true;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (expoAccessToken?.trim()) {
    headers.Authorization = `Bearer ${expoAccessToken.trim()}`;
  }

  const res = await fetchImpl("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers,
    body: JSON.stringify(messages),
  });

  return res.ok;
}

export async function sendWhatsappBusinessMatchAlert(
  params: {
    phoneNumberId: string;
    accessToken: string;
    templateName: string;
    recipientPhoneE164: string;
    recipientFirstName: string;
    hometownDistrict: string;
    neighborhoodName: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const digits = params.recipientPhoneE164.replace(/^\+/, "");
  const res = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(params.phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: digits,
        type: "template",
        template: {
          name: params.templateName,
          language: { code: "en_US" },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: params.recipientFirstName },
                { type: "text", text: params.hometownDistrict },
                { type: "text", text: params.neighborhoodName },
              ],
            },
          ],
        },
      }),
    },
  );
  return res.ok;
}

export async function fetchUserPushTokens(
  adminClient: ReturnType<typeof createClient>,
  userIds: readonly string[],
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (userIds.length === 0) {
    return result;
  }
  const { data, error } = await adminClient
    .from("device_push_tokens")
    .select("user_id, expo_push_token")
    .in("user_id", [...userIds]);

  if (error || !data) {
    return result;
  }
  for (const row of data as Array<{ user_id: string; expo_push_token: string }>) {
    const existing = result.get(row.user_id) ?? [];
    existing.push(row.expo_push_token);
    result.set(row.user_id, existing);
  }
  return result;
}

export async function notifyUserPush(params: {
  recipientUserId: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return;
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const tokenMap = await fetchUserPushTokens(adminClient, [params.recipientUserId]);
  const tokens = tokenMap.get(params.recipientUserId) ?? [];
  if (tokens.length === 0) {
    return;
  }

  const expoToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  await sendExpoPushMessages(
    tokens.map((to) => ({
      to,
      title: params.title,
      body: params.body,
      data: params.data,
      sound: "default" as const,
    })),
    expoToken,
  );
}

export async function dispatchNewHouseholdMatchAlerts(householdId: string): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return;
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await adminClient.rpc("find_whatsapp_match_alert_recipients", {
    p_household_id: householdId,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return;
  }

  const recipients = data as MatchAlertRecipient[];
  const tokenMap = await fetchUserPushTokens(
    adminClient,
    recipients.map((r) => r.user_id),
  );

  const expoToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const waAccessToken = Deno.env.get("WHATSAPP_BUSINESS_ACCESS_TOKEN");
  const waPhoneNumberId = Deno.env.get("WHATSAPP_BUSINESS_PHONE_NUMBER_ID");
  const waTemplateName =
    Deno.env.get("WHATSAPP_MATCH_ALERT_TEMPLATE_NAME") ?? "new_gujarati_neighbor_match";

  for (const recipient of recipients) {
    const pushTokens = tokenMap.get(recipient.user_id) ?? [];
    if (pushTokens.length > 0) {
      const pushOk = await sendExpoPushMessages(
        pushTokens.map((to) => ({
          to,
          title: `New ${recipient.hometown_district} neighbor nearby`,
          body: `A family from ${recipient.hometown_district} just joined near ${recipient.neighborhood_name}.`,
          data: { type: "new_match", householdId },
          sound: "default" as const,
        })),
        expoToken,
      ).catch(() => false);

      await adminClient.from("match_alert_deliveries").upsert(
        {
          recipient_user_id: recipient.user_id,
          trigger_household_id: householdId,
          channel: "push",
          status: pushOk ? "sent" : "failed",
        },
        { onConflict: "recipient_user_id,trigger_household_id,channel", ignoreDuplicates: true },
      );
    }

    if (recipient.whatsapp_alerts_opt_in && waAccessToken && waPhoneNumberId) {
      const waOk = await sendWhatsappBusinessMatchAlert({
        phoneNumberId: waPhoneNumberId,
        accessToken: waAccessToken,
        templateName: waTemplateName,
        recipientPhoneE164: recipient.phone_e164,
        recipientFirstName: recipient.first_name,
        hometownDistrict: recipient.hometown_district,
        neighborhoodName: recipient.neighborhood_name,
      }).catch(() => false);

      await adminClient.from("match_alert_deliveries").upsert(
        {
          recipient_user_id: recipient.user_id,
          trigger_household_id: householdId,
          channel: "whatsapp",
          status: waOk ? "sent" : "failed",
        },
        { onConflict: "recipient_user_id,trigger_household_id,channel", ignoreDuplicates: true },
      );
    }
  }
}
