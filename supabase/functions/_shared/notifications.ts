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

export type ExpoPushSendResult = {
  ok: boolean;
  acceptedTicketIds: string[];
  invalidTokens: string[];
};

export function scheduleEdgeBackgroundTask(task: Promise<unknown>): void {
  const safeTask = Promise.resolve(task).catch(() => undefined);
  const edgeRuntime = (
    globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }
  ).EdgeRuntime;
  if (typeof edgeRuntime?.waitUntil === "function") {
    edgeRuntime.waitUntil(safeTask);
  }
}

const REQUEST_TIMEOUT_MS = 5_000;
const MATCH_DISPATCH_DEADLINE_MS = 25_000;
const MATCH_DISPATCH_CONCURRENCY = 5;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function sendExpoPushMessages(
  messages: readonly ExpoPushMessage[],
  expoAccessToken?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ExpoPushSendResult> {
  if (messages.length === 0) {
    return { ok: true, acceptedTicketIds: [], invalidTokens: [] };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (expoAccessToken?.trim()) {
    headers.Authorization = `Bearer ${expoAccessToken.trim()}`;
  }

  const res = await fetchWithTimeout(
    "https://exp.host/--/api/v2/push/send",
    {
      method: "POST",
      headers,
      body: JSON.stringify(messages),
    },
    fetchImpl,
  );

  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, acceptedTicketIds: [], invalidTokens: [] };
  }

  const body = (await res.json().catch(() => null)) as {
    data?: Array<{ status?: unknown; id?: unknown; details?: { error?: unknown } }>;
  } | null;
  const tickets = Array.isArray(body?.data) ? body.data : null;
  if (!tickets || tickets.length === 0) {
    return { ok: false, acceptedTicketIds: [], invalidTokens: [] };
  }

  const acceptedTicketIds: string[] = [];
  const invalidTokens: string[] = [];
  let allOk = true;
  for (let i = 0; i < tickets.length; i += 1) {
    const ticket = tickets[i];
    if (ticket?.status === "ok") {
      if (typeof ticket.id === "string" && ticket.id.length > 0) {
        acceptedTicketIds.push(ticket.id);
      }
    } else {
      allOk = false;
      if (ticket?.details?.error === "DeviceNotRegistered") {
        const invalidToken = messages[i]?.to;
        if (invalidToken) {
          invalidTokens.push(invalidToken);
        }
      }
    }
  }

  return { ok: allOk && acceptedTicketIds.length > 0, acceptedTicketIds, invalidTokens };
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
  const res = await fetchWithTimeout(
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
    fetchImpl,
  );
  await res.body?.cancel().catch(() => undefined);
  return res.ok;
}

type MinimalAdminClient = {
  from: (table: string) => {
    select: (cols: string) => {
      in: (col: string, vals: string[]) => PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
};

export async function fetchUserPushTokens(
  adminClient: MinimalAdminClient,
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
    throw new Error(
      typeof (error as { message?: unknown } | null)?.message === "string"
        ? (error as { message: string }).message
        : "Unable to fetch push tokens.",
    );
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
}): Promise<boolean> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return false;
  }

  const { createClient } = await import("jsr:@supabase/supabase-js@2");
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let tokenMap: Map<string, string[]>;
  try {
    tokenMap = await fetchUserPushTokens(adminClient, [params.recipientUserId]);
  } catch {
    return false;
  }
  const tokens = tokenMap.get(params.recipientUserId) ?? [];
  if (tokens.length === 0) {
    return true;
  }

  const expoToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const result = await sendExpoPushMessages(
    tokens.map((to) => ({
      to,
      title: params.title,
      body: params.body,
      data: params.data,
      sound: "default" as const,
    })),
    expoToken,
  );
  if (result.invalidTokens.length > 0) {
    try {
      await adminClient
        .from("device_push_tokens")
        .delete()
        .in("expo_push_token", result.invalidTokens);
    } catch {
      // Best-effort stale token cleanup
    }
  }
  return result.ok;
}

export async function dispatchNewHouseholdMatchAlerts(householdId: string): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return;
  }

  const { createClient } = await import("jsr:@supabase/supabase-js@2");
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const startedAt = Date.now();
  const expoToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const waAccessToken = Deno.env.get("WHATSAPP_BUSINESS_ACCESS_TOKEN");
  const waPhoneNumberId = Deno.env.get("WHATSAPP_BUSINESS_PHONE_NUMBER_ID");
  const waTemplateName =
    Deno.env.get("WHATSAPP_MATCH_ALERT_TEMPLATE_NAME") ?? "new_gujarati_neighbor_match";

  const { data: stateRow } = await adminClient
    .from("match_alert_dispatch_state")
    .select("last_cursor_user_id, primary_completed_at")
    .eq("trigger_household_id", householdId)
    .maybeSingle();

  let afterUserId =
    typeof stateRow?.last_cursor_user_id === "string" ? stateRow.last_cursor_user_id : null;
  let primaryCompleted = Boolean(stateRow?.primary_completed_at);
  let hitDeadline = false;

  async function processRecipients(
    recipients: MatchAlertRecipient[],
    retryFailed: boolean,
  ): Promise<void> {
    let tokenMap: Map<string, string[]>;
    try {
      tokenMap = await fetchUserPushTokens(
        adminClient,
        recipients.map((r) => r.user_id),
      );
    } catch {
      return;
    }

    let cursor = 0;
    const workerCount = Math.min(MATCH_DISPATCH_CONCURRENCY, recipients.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (Date.now() - startedAt < MATCH_DISPATCH_DEADLINE_MS) {
          const idx = cursor++;
          if (idx >= recipients.length) {
            return;
          }
          const recipient = recipients[idx];
          if (!recipient) {
            return;
          }

          const pushTokens = tokenMap.get(recipient.user_id) ?? [];
          if (pushTokens.length > 0) {
            const pushResult = await sendExpoPushMessages(
              pushTokens.map((to) => ({
                to,
                title: `New ${recipient.hometown_district} neighbor nearby`,
                body: `A family from ${recipient.hometown_district} just joined near ${recipient.neighborhood_name}.`,
                data: { type: "new_match", householdId },
                sound: "default" as const,
              })),
              expoToken,
            ).catch(() => ({ ok: false, acceptedTicketIds: [], invalidTokens: [] }));

            if (pushResult.invalidTokens.length > 0) {
              try {
                await adminClient
                  .from("device_push_tokens")
                  .delete()
                  .in("expo_push_token", pushResult.invalidTokens);
              } catch {
                // Best-effort stale token cleanup
              }
            }

            await adminClient.from("match_alert_deliveries").upsert(
              {
                recipient_user_id: recipient.user_id,
                trigger_household_id: householdId,
                channel: "push",
                status: pushResult.ok ? "sent" : "failed",
              },
              { onConflict: "recipient_user_id,trigger_household_id,channel" },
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
              { onConflict: "recipient_user_id,trigger_household_id,channel" },
            );
          }
        }
        if (cursor < recipients.length) {
          hitDeadline = true;
        }
      }),
    );

    const lastUserId = recipients[recipients.length - 1]?.user_id ?? null;
    if (!retryFailed && lastUserId) {
      await adminClient.from("match_alert_dispatch_state").upsert(
        {
          trigger_household_id: householdId,
          last_cursor_user_id: lastUserId,
          primary_completed_at: recipients.length < 100 ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "trigger_household_id" },
      );
    }
  }

  while (!primaryCompleted) {
    if (Date.now() - startedAt >= MATCH_DISPATCH_DEADLINE_MS) {
      hitDeadline = true;
      break;
    }

    const { data, error } = await adminClient.rpc("find_whatsapp_match_alert_recipients", {
      p_household_id: householdId,
      p_after_user_id: afterUserId,
      p_retry_failed: false,
    });

    if (error || !Array.isArray(data) || data.length === 0) {
      primaryCompleted = true;
      await adminClient.from("match_alert_dispatch_state").upsert(
        {
          trigger_household_id: householdId,
          last_cursor_user_id: afterUserId,
          primary_completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "trigger_household_id" },
      );
      break;
    }

    const recipients = data as MatchAlertRecipient[];
    await processRecipients(recipients, false);

    if (recipients.length < 100) {
      primaryCompleted = true;
      break;
    }
    afterUserId = recipients[recipients.length - 1]?.user_id ?? null;
  }

  if (primaryCompleted && !hitDeadline && Date.now() - startedAt < MATCH_DISPATCH_DEADLINE_MS) {
    const { data: failedData } = await adminClient.rpc("find_whatsapp_match_alert_recipients", {
      p_household_id: householdId,
      p_after_user_id: null,
      p_retry_failed: true,
    });
    if (Array.isArray(failedData) && failedData.length > 0) {
      await processRecipients(failedData as MatchAlertRecipient[], true);
    }
  }

  if (hitDeadline) {
    scheduleEdgeBackgroundTask(
      fetch(`${supabaseUrl}/functions/v1/dispatch-match-alerts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ householdId }),
      }),
    );
  }
}
