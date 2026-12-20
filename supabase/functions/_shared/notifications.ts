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

export type StoredPushToken = {
  token: string;
  updatedAt: string;
};

const REQUEST_TIMEOUT_MS = 5_000;
const MATCH_DISPATCH_DEADLINE_MS = 25_000;
const MATCH_DISPATCH_CONCURRENCY = 5;

export function scheduleEdgeBackgroundTask(task: Promise<unknown>): void {
  const safeTask = Promise.resolve(task).catch(() => undefined);
  const edgeRuntime = (
    globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }
  ).EdgeRuntime;
  if (typeof edgeRuntime?.waitUntil === "function") {
    edgeRuntime.waitUntil(safeTask);
  }
}

async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  consumeResponse: (res: Response) => Promise<T>,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    return await consumeResponse(res);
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

  return await fetchWithTimeout(
    "https://exp.host/--/api/v2/push/send",
    {
      method: "POST",
      headers,
      body: JSON.stringify(messages),
    },
    fetchImpl,
    async (res) => {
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
    },
  );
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
  return await fetchWithTimeout(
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
    async (res) => {
      await res.body?.cancel().catch(() => undefined);
      return res.ok;
    },
  );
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
): Promise<Map<string, StoredPushToken[]>> {
  const result = new Map<string, StoredPushToken[]>();
  if (userIds.length === 0) {
    return result;
  }
  const { data, error } = await adminClient
    .from("device_push_tokens")
    .select("user_id, expo_push_token, updated_at")
    .in("user_id", [...userIds]);

  if (error || !data) {
    throw new Error(
      typeof (error as { message?: unknown } | null)?.message === "string"
        ? (error as { message: string }).message
        : "Unable to fetch push tokens.",
    );
  }
  for (const row of data as Array<{
    user_id: string;
    expo_push_token: string;
    updated_at?: string;
  }>) {
    const existing = result.get(row.user_id) ?? [];
    existing.push({
      token: row.expo_push_token,
      updatedAt: row.updated_at ?? new Date().toISOString(),
    });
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

  let tokenMap: Map<string, StoredPushToken[]>;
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
    tokens.map((entry) => ({
      to: entry.token,
      title: params.title,
      body: params.body,
      data: params.data,
      sound: "default" as const,
    })),
    expoToken,
  );

  if (result.invalidTokens.length > 0) {
    const tokenTimestamps = new Map(tokens.map((t) => [t.token, t.updatedAt]));
    for (const invalidToken of result.invalidTokens) {
      const updatedAt = tokenTimestamps.get(invalidToken);
      if (!updatedAt) {
        continue;
      }
      try {
        await adminClient
          .from("device_push_tokens")
          .delete()
          .eq("user_id", params.recipientUserId)
          .eq("expo_push_token", invalidToken)
          .lte("updated_at", updatedAt);
      } catch {
        // Best-effort stale token cleanup
      }
    }
  }

  return result.ok || result.acceptedTicketIds.length > 0;
}

export type DispatchMatchAlertsOptions = {
  resetCursor?: boolean;
  deadlineAtMs?: number;
  nowMs?: () => number;
  // Optional dependency overrides for unit testing
  // deno-lint-ignore no-explicit-any
  adminClient?: any;
  expoToken?: string;
  waAccessToken?: string;
  waPhoneNumberId?: string;
  waTemplateName?: string;
  sendPush?: typeof sendExpoPushMessages;
  sendWhatsapp?: typeof sendWhatsappBusinessMatchAlert;
  scheduleContinuation?: (householdId: string) => void;
};

function readEnv(name: string): string | undefined {
  return typeof Deno !== "undefined" ? Deno.env.get(name) : undefined;
}

export async function dispatchNewHouseholdMatchAlerts(
  householdId: string,
  options: DispatchMatchAlertsOptions = {},
): Promise<void> {
  const nowMs = options.nowMs ?? (() => Date.now());
  const supabaseUrl = readEnv("SUPABASE_URL");
  const serviceRoleKey = readEnv("SUPABASE_SERVICE_ROLE_KEY");

  let adminClient = options.adminClient;
  if (!adminClient) {
    if (!supabaseUrl || !serviceRoleKey) {
      return;
    }
    const { createClient } = await import("jsr:@supabase/supabase-js@2");
    adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  const lockOwner = crypto.randomUUID();
  const { data: claimed, error: claimErr } = await adminClient.rpc("claim_match_alert_dispatch", {
    p_household_id: householdId,
    p_lock_owner: lockOwner,
    p_ttl_seconds: 60,
  });
  if (claimErr || claimed !== true) {
    if (options.resetCursor) {
      try {
        await adminClient.rpc("request_match_alert_rescan", { p_household_id: householdId });
      } catch {
        // Best-effort rescan request
      }
    }
    return;
  }

  try {
    const effectiveDeadlineAtMs = options.deadlineAtMs ?? nowMs() + MATCH_DISPATCH_DEADLINE_MS;
    const expoToken = options.expoToken ?? readEnv("EXPO_ACCESS_TOKEN");
    const waAccessToken = options.waAccessToken ?? readEnv("WHATSAPP_BUSINESS_ACCESS_TOKEN");
    const waPhoneNumberId = options.waPhoneNumberId ?? readEnv("WHATSAPP_BUSINESS_PHONE_NUMBER_ID");
    const waTemplateName =
      options.waTemplateName ??
      readEnv("WHATSAPP_MATCH_ALERT_TEMPLATE_NAME") ??
      "new_gujarati_neighbor_match";
    const sendPushFn = options.sendPush ?? sendExpoPushMessages;
    const sendWhatsappFn = options.sendWhatsapp ?? sendWhatsappBusinessMatchAlert;

    if (options.resetCursor) {
      const { error: resetErr } = await adminClient.rpc("reset_match_alert_dispatch_cursor", {
        p_household_id: householdId,
        p_lock_owner: lockOwner,
      });
      if (resetErr) {
        return;
      }
    }

    const { data: stateRow, error: stateErr } = await adminClient
      .from("match_alert_dispatch_state")
      .select("last_cursor_user_id, primary_completed_at, rescan_requested")
      .eq("trigger_household_id", householdId)
      .maybeSingle();

    if (stateErr) {
      return;
    }

    let afterUserId =
      typeof stateRow?.last_cursor_user_id === "string" ? stateRow.last_cursor_user_id : null;
    let primaryCompleted = Boolean(stateRow?.primary_completed_at);

    if (stateRow?.rescan_requested && !options.resetCursor) {
      const { error: resetErr } = await adminClient.rpc("reset_match_alert_dispatch_cursor", {
        p_household_id: householdId,
        p_lock_owner: lockOwner,
      });
      if (resetErr) {
        return;
      }
      afterUserId = null;
      primaryCompleted = false;
    }

    let hitDeadline = false;

    async function processRecipients(
      recipients: MatchAlertRecipient[],
      retryFailed: boolean,
    ): Promise<{ ok: boolean; lastCompletedIdx: number }> {
      let tokenMap: Map<string, StoredPushToken[]>;
      try {
        tokenMap = await fetchUserPushTokens(
          adminClient,
          recipients.map((r) => r.user_id),
        );
      } catch {
        return { ok: false, lastCompletedIdx: -1 };
      }

      const skipChannelsByUser = new Map<string, Set<string>>();
      const failedCreatedMsByUser = new Map<string, Map<string, number>>();
      if (recipients.length > 0) {
        const { data: existingRows, error: existingErr } = await adminClient
          .from("match_alert_deliveries")
          .select("recipient_user_id, channel, status, attempt_count, created_at")
          .eq("trigger_household_id", householdId)
          .in(
            "recipient_user_id",
            recipients.map((r) => r.user_id),
          );
        if (existingErr) {
          return { ok: false, lastCompletedIdx: -1 };
        }
        const retryCutoffMs = nowMs() - 7 * 24 * 60 * 60 * 1000;
        for (const row of (existingRows ?? []) as Array<{
          recipient_user_id: string;
          channel: string;
          status?: string;
          attempt_count?: number;
          created_at?: string;
        }>) {
          const createdMs = row.created_at ? Date.parse(row.created_at) : nowMs();
          const isSent = row.status === "sent";
          const isRetryExhausted =
            row.status === "failed" &&
            ((row.attempt_count ?? 1) >= 5 ||
              (Number.isFinite(createdMs) && createdMs <= retryCutoffMs));
          if (isSent || isRetryExhausted) {
            const set = skipChannelsByUser.get(row.recipient_user_id) ?? new Set<string>();
            set.add(row.channel);
            skipChannelsByUser.set(row.recipient_user_id, set);
          } else if (row.status === "failed" && Number.isFinite(createdMs)) {
            const channelMap =
              failedCreatedMsByUser.get(row.recipient_user_id) ?? new Map<string, number>();
            channelMap.set(row.channel, createdMs);
            failedCreatedMsByUser.set(row.recipient_user_id, channelMap);
          }
        }
      }

      const isChannelRetryExpired = (userId: string, channel: string): boolean => {
        const createdMs = failedCreatedMsByUser.get(userId)?.get(channel);
        if (createdMs === undefined) {
          return false;
        }
        return createdMs <= nowMs() - 7 * 24 * 60 * 60 * 1000;
      };

      const completed = new Array<boolean>(recipients.length).fill(false);
      let cursor = 0;
      const workerCount = Math.min(MATCH_DISPATCH_CONCURRENCY, recipients.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (nowMs() < effectiveDeadlineAtMs) {
            const idx = cursor++;
            if (idx >= recipients.length) {
              return;
            }
            const recipient = recipients[idx];
            if (!recipient) {
              return;
            }

            const skippedChannels = skipChannelsByUser.get(recipient.user_id);
            let recipientOk = true;

            const pushTokens = tokenMap.get(recipient.user_id) ?? [];
            if (
              pushTokens.length > 0 &&
              !skippedChannels?.has("push") &&
              !isChannelRetryExpired(recipient.user_id, "push")
            ) {
              if (nowMs() >= effectiveDeadlineAtMs) {
                hitDeadline = true;
                return;
              }
              const pushResult = await sendPushFn(
                pushTokens.map((entry) => ({
                  to: entry.token,
                  title: `New ${recipient.hometown_district} neighbor nearby`,
                  body: `A family from ${recipient.hometown_district} just joined near ${recipient.neighborhood_name}.`,
                  data: { type: "new_match", householdId },
                  sound: "default" as const,
                })),
                expoToken,
              ).catch(() => ({ ok: false, acceptedTicketIds: [], invalidTokens: [] }));

              if (pushResult.invalidTokens.length > 0) {
                const tokenTimestamps = new Map(pushTokens.map((t) => [t.token, t.updatedAt]));
                for (const invalidToken of pushResult.invalidTokens) {
                  const updatedAt = tokenTimestamps.get(invalidToken);
                  if (!updatedAt) {
                    continue;
                  }
                  try {
                    await adminClient
                      .from("device_push_tokens")
                      .delete()
                      .eq("user_id", recipient.user_id)
                      .eq("expo_push_token", invalidToken)
                      .lte("updated_at", updatedAt);
                  } catch {
                    // Best-effort stale token cleanup
                  }
                }
              }

              const pushSentOrPartial = pushResult.ok || pushResult.acceptedTicketIds.length > 0;
              const { error: pushLogErr } = await adminClient.from("match_alert_deliveries").upsert(
                {
                  recipient_user_id: recipient.user_id,
                  trigger_household_id: householdId,
                  channel: "push",
                  status: pushSentOrPartial ? "sent" : "failed",
                },
                { onConflict: "recipient_user_id,trigger_household_id,channel" },
              );
              if (pushLogErr) {
                recipientOk = false;
              }
            }

            if (
              recipient.whatsapp_alerts_opt_in &&
              waAccessToken &&
              waPhoneNumberId &&
              !skippedChannels?.has("whatsapp") &&
              !isChannelRetryExpired(recipient.user_id, "whatsapp")
            ) {
              const waOk = await sendWhatsappFn({
                phoneNumberId: waPhoneNumberId,
                accessToken: waAccessToken,
                templateName: waTemplateName,
                recipientPhoneE164: recipient.phone_e164,
                recipientFirstName: recipient.first_name,
                hometownDistrict: recipient.hometown_district,
                neighborhoodName: recipient.neighborhood_name,
              }).catch(() => false);

              const { error: waLogErr } = await adminClient.from("match_alert_deliveries").upsert(
                {
                  recipient_user_id: recipient.user_id,
                  trigger_household_id: householdId,
                  channel: "whatsapp",
                  status: waOk ? "sent" : "failed",
                },
                { onConflict: "recipient_user_id,trigger_household_id,channel" },
              );
              if (waLogErr) {
                recipientOk = false;
              }
            }

            completed[idx] = recipientOk;
          }
          if (cursor < recipients.length) {
            hitDeadline = true;
          }
        }),
      );

      let lastCompletedIdx = -1;
      while (lastCompletedIdx + 1 < completed.length && completed[lastCompletedIdx + 1] === true) {
        lastCompletedIdx += 1;
      }

      if (!retryFailed && lastCompletedIdx >= 0) {
        const savedCursorId = recipients[lastCompletedIdx]?.user_id ?? afterUserId;
        const pageFinished = recipients.length < 100 && lastCompletedIdx === recipients.length - 1;
        await adminClient.from("match_alert_dispatch_state").upsert(
          {
            trigger_household_id: householdId,
            last_cursor_user_id: savedCursorId,
            primary_completed_at: pageFinished ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "trigger_household_id" },
        );
      }

      return { ok: true, lastCompletedIdx };
    }

    while (!primaryCompleted) {
      if (nowMs() >= effectiveDeadlineAtMs) {
        hitDeadline = true;
        break;
      }

      const { data, error } = await adminClient.rpc("find_whatsapp_match_alert_recipients", {
        p_household_id: householdId,
        p_after_user_id: afterUserId,
        p_retry_failed: false,
      });

      if (error) {
        break;
      }

      if (!Array.isArray(data) || data.length === 0) {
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
      const pageResult = await processRecipients(recipients, false);
      if (!pageResult.ok || pageResult.lastCompletedIdx < recipients.length - 1) {
        break;
      }

      afterUserId = recipients[pageResult.lastCompletedIdx]?.user_id ?? afterUserId;
      if (recipients.length < 100) {
        primaryCompleted = true;
        break;
      }
    }

    let retryAfterUserId: string | null = null;
    while (primaryCompleted && !hitDeadline && nowMs() < effectiveDeadlineAtMs) {
      const { data: failedData, error: failedErr } = await adminClient.rpc(
        "find_whatsapp_match_alert_recipients",
        {
          p_household_id: householdId,
          p_after_user_id: retryAfterUserId,
          p_retry_failed: true,
        },
      );
      if (failedErr || !Array.isArray(failedData) || failedData.length === 0) {
        break;
      }
      const failedRecipients = failedData as MatchAlertRecipient[];
      const retryResult = await processRecipients(failedRecipients, true);
      if (!retryResult.ok || retryResult.lastCompletedIdx < failedRecipients.length - 1) {
        break;
      }
      retryAfterUserId =
        failedRecipients[retryResult.lastCompletedIdx]?.user_id ?? retryAfterUserId;
      if (failedRecipients.length < 100) {
        break;
      }
    }

    if (hitDeadline) {
      if (options.scheduleContinuation) {
        options.scheduleContinuation(householdId);
      } else if (supabaseUrl && serviceRoleKey) {
        const authHeaders: Record<string, string> = serviceRoleKey.startsWith("sb_secret_")
          ? { apikey: serviceRoleKey, "Content-Type": "application/json" }
          : { Authorization: `Bearer ${serviceRoleKey}`, "Content-Type": "application/json" };
        scheduleEdgeBackgroundTask(
          fetchWithTimeout(
            `${supabaseUrl}/functions/v1/dispatch-match-alerts`,
            {
              method: "POST",
              headers: authHeaders,
              body: JSON.stringify({ householdId }),
            },
            fetch,
            async (res) => {
              await res.body?.cancel().catch(() => undefined);
              if (!res.ok) {
                console.error(`dispatch-match-alerts continuation returned HTTP ${res.status}`);
              }
            },
          ),
        );
      }
    }
  } finally {
    await adminClient.rpc("release_match_alert_dispatch", {
      p_household_id: householdId,
      p_lock_owner: lockOwner,
    });
  }
}

export type SweepMatchAlertsOptions = {
  nowMs?: () => number;
  // deno-lint-ignore no-explicit-any
  adminClient?: any;
  dispatchHousehold?: (householdId: string, options: DispatchMatchAlertsOptions) => Promise<void>;
};

export async function sweepPendingMatchAlerts(
  limit = 25,
  options: SweepMatchAlertsOptions = {},
): Promise<{ sweptHouseholds: number }> {
  const nowMs = options.nowMs ?? (() => Date.now());
  let adminClient = options.adminClient;
  if (!adminClient) {
    const supabaseUrl = readEnv("SUPABASE_URL");
    const serviceRoleKey = readEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return { sweptHouseholds: 0 };
    }

    const { createClient } = await import("jsr:@supabase/supabase-js@2");
    adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const { data, error } = await adminClient.rpc("find_pending_match_alert_households", {
    p_limit: boundedLimit,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { sweptHouseholds: 0 };
  }

  const deadlineAtMs = nowMs() + MATCH_DISPATCH_DEADLINE_MS;
  const dispatchFn = options.dispatchHousehold ?? dispatchNewHouseholdMatchAlerts;
  let sweptHouseholds = 0;

  for (const row of data as Array<{ household_id?: unknown }>) {
    if (nowMs() >= deadlineAtMs) {
      break;
    }
    if (typeof row.household_id !== "string") {
      continue;
    }
    await dispatchFn(row.household_id, {
      deadlineAtMs,
      nowMs,
      adminClient,
    });
    sweptHouseholds += 1;
  }

  return { sweptHouseholds };
}
