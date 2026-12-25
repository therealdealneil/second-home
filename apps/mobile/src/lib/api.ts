import {
  BlurredPreviewResponseSchema,
  CommunityPinSchema,
  CreateCommunityPinResponseSchema,
  CreateHouseholdResponseSchema,
  EXACT_HOMETOWN_RADIUS_METERS,
  GpsHeartbeatResponseSchema,
  JoinHouseholdResponseSchema,
  MapQueryResponseSchema,
  MyVouchRowsSchema,
  RespondConnectionRowsSchema,
  RpcBlockedHouseholdRowsSchema,
  RpcCommunityPinRowsSchema,
  RpcConnectedHouseholdRowsSchema,
  RpcMyConnectionRowsSchema,
  SafeHouseholdRowSchema,
  SafeUserProfileRowSchema,
  SendConnectionResponseSchema,
  SendSmsOtpResponseSchema,
  ToggleCommunityPinEndorsementResponseSchema,
  UnblockHouseholdRowsSchema,
  UpdateHouseholdLocationResponseSchema,
  UpdateMyHometownRowsSchema,
  UpdateMyProfileRpcRowsSchema,
  VouchForUserRowsSchema,
  WaitlistSignupResponseSchema,
  WithdrawConnectionRowsSchema,
  mapBlurredPreviewResponseToResult,
  mapRpcBlockedHouseholdRow,
  mapRpcCommunityPinRowToPin,
  mapRpcConnectedHouseholdToDetail,
  mapRpcHouseholdToPin,
  mapRpcMyConnectionRowToRecord,
  mapWebCommunityPinRowToPin,
  normalizePhoneE164,
  type AgeBracket,
  type BlockedHouseholdSummary,
  type BlurredPreviewResult,
  type CommunityPin,
  type CommunityPinCategory,
  type CommunityPinReportReason,
  type ConnectedHouseholdDetail,
  type ConnectionRelationshipType,
  type CreateCommunityPinPayload,
  type CreateHouseholdResponse,
  type DiscoveryFilters,
  type GpsHeartbeatResponse,
  type GujaratLocation,
  type JoinHouseholdResponse,
  type LatLng,
  type LifeStage,
  type LiveConnectionRecord,
  type MatchedHouseholdPin,
  type ProfileUpdateInput,
  type ReportReasonCode,
  type SafeHouseholdRow,
  type SafeUserProfileRow,
  type SchemaParser,
  type SendConnectionResponse,
  type ToggleCommunityPinEndorsementResponse,
  type UpdateHouseholdLocationResponse,
  type UpdateMyHometownRow,
  type UpdateMyProfileRpcRow,
  type VouchForUserRow,
  type WaitlistMetro,
  type WithdrawConnectionRow,
} from "@second-home/shared";
import { clearStoredAppleAttestKey, runWithAttestedRequest } from "./attestation";
import { extractFunctionErrorMessage, requireSupabase } from "./auth";
import { getSupabaseClient } from "./supabase";

const METERS_PER_MILE = 1609.344;

export type MyProfileAndHousehold = {
  profile: SafeUserProfileRow;
  household: SafeHouseholdRow;
  inviteCode: string | null;
};

async function invokeEdgeFunction<T>(
  name: string,
  body: Record<string, unknown>,
  schema: SchemaParser<T>,
  fallbackError: string,
  attestationContext?: { userId: string | null; keyId?: string },
): Promise<T> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.functions.invoke(name, {
    method: "POST",
    body,
  });

  if (error) {
    const message = await extractFunctionErrorMessage(error, fallbackError);
    if (
      attestationContext?.userId &&
      attestationContext.keyId &&
      message.toLowerCase().includes("attestation key is not registered")
    ) {
      await clearStoredAppleAttestKey(attestationContext.userId, attestationContext.keyId);
    }
    throw new Error(message);
  }

  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`Unexpected response from ${name}.`);
  }
  return parsed.data;
}

function invokeAttestedEdgeFunction<T>(
  name: string,
  payload: Record<string, unknown>,
  schema: SchemaParser<T>,
  fallbackError: string,
): Promise<T> {
  return runWithAttestedRequest(payload, (attestation, initiatingUserId) =>
    invokeEdgeFunction(name, { ...payload, attestation }, schema, fallbackError, {
      userId: initiatingUserId,
      keyId: attestation.keyId,
    }),
  );
}

export async function fetchLiveBlurredPreview(params: {
  center: { lat: number; lng: number };
  selectedOrigin: GujaratLocation;
}): Promise<BlurredPreviewResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }

  const data = await invokeEdgeFunction(
    "blurred-preview",
    {
      currentLng: params.center.lng,
      currentLat: params.center.lat,
      currentRadiusMeters: 10 * METERS_PER_MILE,
      hometownLocationId: params.selectedOrigin.id,
      hometownRadiusMeters: EXACT_HOMETOWN_RADIUS_METERS,
    },
    BlurredPreviewResponseSchema,
    "Unable to load nearby match preview.",
  );

  return mapBlurredPreviewResponseToResult(data);
}

export async function createLiveHousehold(params: {
  gps: { lat: number; lng: number; accuracyMeters: number | null; mocked?: boolean };
  hometownLocationId: string;
  firstName: string;
  avatarUrl?: string | null;
  ageBracket: AgeBracket | null;
  lifeStage: LifeStage | null;
  interests: readonly string[];
  whatsappAlertsOptIn?: boolean;
}): Promise<CreateHouseholdResponse> {
  const payload = {
    gps: {
      lat: params.gps.lat,
      lng: params.gps.lng,
      ...(params.gps.accuracyMeters !== null ? { accuracyMeters: params.gps.accuracyMeters } : {}),
      ...(params.gps.mocked !== undefined ? { mocked: params.gps.mocked } : {}),
    },
    hometownLocationId: params.hometownLocationId,
    firstName: params.firstName,
    ...(params.avatarUrl ? { avatarUrl: params.avatarUrl } : {}),
    ageBracket: params.ageBracket,
    lifeStage: params.lifeStage,
    interests: [...params.interests],
    whatsappAlertsOptIn: params.whatsappAlertsOptIn ?? false,
  };

  return invokeAttestedEdgeFunction(
    "create-household",
    payload,
    CreateHouseholdResponseSchema,
    "Unable to create your household pin.",
  );
}

export async function joinLiveHousehold(params: {
  gps: { lat: number; lng: number; accuracyMeters: number | null; mocked?: boolean };
  inviteCode: string;
  hometownLocationId: string;
  firstName: string;
  avatarUrl?: string | null;
  ageBracket: AgeBracket | null;
  interests: readonly string[];
  whatsappAlertsOptIn?: boolean;
}): Promise<JoinHouseholdResponse> {
  const payload = {
    gps: {
      lat: params.gps.lat,
      lng: params.gps.lng,
      ...(params.gps.accuracyMeters !== null ? { accuracyMeters: params.gps.accuracyMeters } : {}),
      ...(params.gps.mocked !== undefined ? { mocked: params.gps.mocked } : {}),
    },
    inviteCode: params.inviteCode,
    hometownLocationId: params.hometownLocationId,
    firstName: params.firstName,
    ...(params.avatarUrl ? { avatarUrl: params.avatarUrl } : {}),
    ageBracket: params.ageBracket,
    interests: [...params.interests],
    whatsappAlertsOptIn: params.whatsappAlertsOptIn ?? false,
  };

  return invokeAttestedEdgeFunction(
    "join-household",
    payload,
    JoinHouseholdResponseSchema,
    "Unable to join household.",
  );
}

export async function fetchLiveMatchingHouseholds(params: {
  center: { lat: number; lng: number };
  selectedOrigin: GujaratLocation | null;
  filters: DiscoveryFilters;
}): Promise<MatchedHouseholdPin[]> {
  const useExactOrigin =
    params.filters.originMode === "exact_town" && params.selectedOrigin !== null;

  const data = await invokeEdgeFunction(
    "map-query",
    {
      currentLng: params.center.lng,
      currentLat: params.center.lat,
      currentRadiusMeters: params.filters.radiusMiles * METERS_PER_MILE,
      hometownLng: useExactOrigin ? params.selectedOrigin!.lng : null,
      hometownLat: useExactOrigin ? params.selectedOrigin!.lat : null,
      hometownRadiusMeters: useExactOrigin ? EXACT_HOMETOWN_RADIUS_METERS : null,
      ageBrackets: params.filters.ageBrackets.length > 0 ? params.filters.ageBrackets : null,
      lifeStages: params.filters.lifeStages.length > 0 ? params.filters.lifeStages : null,
    },
    MapQueryResponseSchema,
    "Unable to load matching households.",
  );

  return data.households.map((row) =>
    mapRpcHouseholdToPin(row, params.selectedOrigin?.district ?? null),
  );
}

export async function fetchCurrentUserProfileAndHousehold(
  userId: string,
): Promise<MyProfileAndHousehold | null> {
  const supabase = requireSupabase();

  // Explicit safe column list — never select("*") or phone_e164.
  const { data: userRow, error: userErr } = await supabase
    .from("users")
    .select(
      "id, household_id, is_household_admin, first_name, avatar_url, age_bracket, hometown_name, hometown_district, interests, bio, years_in_metro, profession_field, alma_mater, status, is_hometown_visit_verified, whatsapp_alerts_opt_in",
    )
    .eq("id", userId)
    .maybeSingle();

  if (userErr) {
    throw new Error(userErr.message);
  }
  if (!userRow) {
    return null;
  }

  const parsedUser = SafeUserProfileRowSchema.safeParse(userRow);
  if (!parsedUser.success) {
    throw new Error("Invalid user profile payload.");
  }

  // Explicit safe column list — never select("*"), exact_current_geog, or invite_code.
  const { data: householdRow, error: hhErr } = await supabase
    .from("households")
    .select("id, display_label, life_stage, neighborhood_name, is_verified_local")
    .eq("id", parsedUser.data.household_id)
    .maybeSingle();

  if (hhErr) {
    throw new Error(hhErr.message);
  }
  if (!householdRow) {
    return null;
  }

  const parsedHousehold = SafeHouseholdRowSchema.safeParse(householdRow);
  if (!parsedHousehold.success) {
    throw new Error("Invalid household payload.");
  }

  let inviteCode: string | null = null;
  if (parsedUser.data.is_household_admin) {
    try {
      const { data: rpcCode, error: inviteErr } = await supabase.rpc(
        "get_my_household_invite_code",
      );
      if (!inviteErr && typeof rpcCode === "string" && rpcCode.length > 0) {
        inviteCode = rpcCode;
      }
    } catch {
      inviteCode = null;
    }
  }

  return {
    profile: parsedUser.data,
    household: parsedHousehold.data,
    inviteCode,
  };
}

type ListableConnectionStatus = "pending" | "accepted" | "declined";

async function fetchLiveConnectionsByStatus(params: {
  status: ListableConnectionStatus;
  limit: number;
  offset: number;
}): Promise<LiveConnectionRecord[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("list_my_connections", {
    p_status: params.status,
    p_limit: params.limit,
    p_offset: params.offset,
  });

  if (error) {
    throw new Error(error.message);
  }

  const parsed = RpcMyConnectionRowsSchema.safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error("Received an unexpected connections payload.");
  }

  return parsed.data.map(mapRpcMyConnectionRowToRecord);
}

const CONNECTIONS_MAX_PAGE_SIZE = 500;
const CONNECTIONS_MAX_PAGES_PER_STATUS = 20;

async function fetchAllLiveConnectionsByStatus(
  status: ListableConnectionStatus,
  pageSize: number,
): Promise<LiveConnectionRecord[]> {
  const effectivePageSize = Math.min(Math.max(pageSize, 1), CONNECTIONS_MAX_PAGE_SIZE);
  const collected: LiveConnectionRecord[] = [];

  for (let page = 0; page < CONNECTIONS_MAX_PAGES_PER_STATUS; page += 1) {
    const rows = await fetchLiveConnectionsByStatus({
      status,
      limit: effectivePageSize,
      offset: page * effectivePageSize,
    });
    collected.push(...rows);
    if (rows.length < effectivePageSize) {
      break;
    }
  }

  return collected;
}

export async function fetchLiveConnections(options?: {
  status?: ListableConnectionStatus;
  limit?: number;
  offset?: number;
}): Promise<LiveConnectionRecord[]> {
  const limit = options?.limit ?? CONNECTIONS_MAX_PAGE_SIZE;
  const offset = options?.offset ?? 0;

  if (options?.status) {
    return fetchLiveConnectionsByStatus({ status: options.status, limit, offset });
  }

  // Load each status independently across all pages so a large accepted list can never crowd out pending requests.
  const [pending, accepted, declined] = await Promise.all([
    fetchAllLiveConnectionsByStatus("pending", limit),
    fetchAllLiveConnectionsByStatus("accepted", limit),
    fetchAllLiveConnectionsByStatus("declined", limit),
  ]);

  const byId = new Map<string, LiveConnectionRecord>();
  for (const record of [...pending, ...accepted, ...declined]) {
    byId.set(record.connectionId, record);
  }
  return Array.from(byId.values());
}

export async function fetchLiveConnectedHouseholds(params: {
  center: LatLng | null;
  selectedOriginDistrict?: string | null;
}): Promise<ConnectedHouseholdDetail[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("list_my_connected_households", {
    p_current_lng: params.center?.lng ?? null,
    p_current_lat: params.center?.lat ?? null,
  });

  if (error) {
    throw new Error(error.message);
  }

  const parsed = RpcConnectedHouseholdRowsSchema.safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error("Received an unexpected connected households payload.");
  }

  return parsed.data.map((row) =>
    mapRpcConnectedHouseholdToDetail(row, params.selectedOriginDistrict ?? null),
  );
}

export async function sendLiveConnectionRequest(params: {
  recipientId: string;
  icebreakerText?: string | null;
  relationshipType?: ConnectionRelationshipType;
}): Promise<SendConnectionResponse> {
  const relationshipType = params.relationshipType ?? "neighbor_intro";
  const trimmedNote = params.icebreakerText?.trim() ?? "";
  const payload: Record<string, unknown> = {
    recipientId: params.recipientId,
    relationshipType,
    ...(trimmedNote.length > 0 ? { icebreakerText: trimmedNote } : {}),
  };
  return invokeAttestedEdgeFunction(
    "send-connection-request",
    payload,
    SendConnectionResponseSchema,
    relationshipType === "known_friend"
      ? "Unable to send friend confirmation."
      : "Unable to send introduction.",
  );
}

export async function withdrawLiveConnectionRequest(
  connectionId: string,
): Promise<WithdrawConnectionRow> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("withdraw_connection_request", {
    p_connection_id: connectionId,
  });

  if (error) {
    throw new Error(error.message);
  }

  const parsed = WithdrawConnectionRowsSchema.safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error("Received an unexpected withdraw confirmation.");
  }
  const first = parsed.data[0];
  if (!first) {
    throw new Error("Withdraw request did not return a confirmation.");
  }
  return first;
}

export async function respondToLiveConnectionRequest(params: {
  connectionId: string;
  action: "accept" | "decline";
}) {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("respond_to_connection_request", {
    p_connection_id: params.connectionId,
    p_action: params.action,
  });

  if (error) {
    throw new Error(error.message);
  }

  const rows = RespondConnectionRowsSchema.parse(data ?? []);
  const first = rows[0];
  if (!first) {
    throw new Error("Connection response did not return an updated record.");
  }
  return first;
}

export async function fetchLiveWhatsappHandoffLink(connectionId: string): Promise<string> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("get_whatsapp_handoff_link", {
    p_connection_id: connectionId,
  });

  if (error) {
    throw new Error(error.message);
  }
  if (typeof data !== "string" || !data.startsWith("https://wa.me/")) {
    throw new Error("WhatsApp handoff link is unavailable for this connection.");
  }
  return data;
}

export async function setLiveGhostMode(paused: boolean): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("set_ghost_mode", { p_enabled: paused });
  if (error) {
    throw new Error(error.message);
  }
}

export async function blockLiveUser(targetUserId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("block_user", { p_target_user_id: targetUserId });
  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchBlockedHouseholds(): Promise<BlockedHouseholdSummary[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("list_blocked_households");
  if (error) {
    throw new Error(error.message);
  }
  return RpcBlockedHouseholdRowsSchema.parse(data ?? []).map(mapRpcBlockedHouseholdRow);
}

export async function unblockLiveHousehold(targetHouseholdId: string): Promise<void> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("unblock_household", {
    p_target_household_id: targetHouseholdId,
  });
  if (error) {
    throw new Error(error.message);
  }
  UnblockHouseholdRowsSchema.parse(data ?? []);
}

export async function updateLiveMyHometown(locationId: string): Promise<UpdateMyHometownRow> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("update_my_hometown", {
    p_location_id: locationId,
  });
  if (error) {
    throw new Error(error.message);
  }
  const rows = UpdateMyHometownRowsSchema.parse(data ?? []);
  const first = rows[0];
  if (!first) {
    throw new Error("Hometown update did not return a confirmation.");
  }
  return first;
}

export async function updateLiveHouseholdLocation(gps: {
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
  mocked?: boolean;
}): Promise<UpdateHouseholdLocationResponse> {
  const normalizedGps: Record<string, unknown> = {
    lat: gps.lat,
    lng: gps.lng,
  };
  if (
    typeof gps.accuracyMeters === "number" &&
    Number.isFinite(gps.accuracyMeters) &&
    gps.accuracyMeters > 0
  ) {
    normalizedGps.accuracyMeters = gps.accuracyMeters;
  }
  if (typeof gps.mocked === "boolean") {
    normalizedGps.mocked = gps.mocked;
  }
  return invokeAttestedEdgeFunction(
    "update-household-location",
    { gps: normalizedGps },
    UpdateHouseholdLocationResponseSchema,
    "Unable to update household location right now.",
  );
}

export async function fetchMyVouchedUserIds(userId: string): Promise<string[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("hometown_vouches")
    .select("vouched_user_id")
    .eq("voucher_id", userId);

  if (error) {
    throw new Error(error.message);
  }

  return MyVouchRowsSchema.parse(data ?? []).map((row) => row.vouched_user_id);
}

export async function vouchLiveUser(targetUserId: string): Promise<VouchForUserRow> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("vouch_for_user", { p_vouched_user_id: targetUserId });
  if (error) {
    throw new Error(error.message);
  }
  const rows = VouchForUserRowsSchema.parse(data ?? []);
  const first = rows[0];
  if (!first) {
    throw new Error("Vouch request did not return a confirmation.");
  }
  return first;
}

export async function reportLiveUser(params: {
  reportedUserId: string;
  reasonCode: ReportReasonCode;
  details?: string;
}): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("report_user", {
    p_reported_user_id: params.reportedUserId,
    p_reason_code: params.reasonCode,
    p_details: params.details ?? null,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function submitLiveWaitlistSignup(params: {
  metro: WaitlistMetro;
  customCity?: string;
  contact: string;
}): Promise<{ ok: true; resolvedCity: string }> {
  return invokeEdgeFunction(
    "waitlist-signup",
    {
      metro: params.metro,
      ...(params.customCity ? { customCity: params.customCity } : {}),
      contact: params.contact,
      source: "mobile",
    },
    WaitlistSignupResponseSchema,
    "Unable to save waitlist signup right now.",
  );
}

export async function sendLiveGpsHeartbeat(gps: {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  mocked?: boolean;
}): Promise<GpsHeartbeatResponse> {
  const payload = {
    gps: {
      lat: gps.lat,
      lng: gps.lng,
      ...(gps.accuracyMeters !== null ? { accuracyMeters: gps.accuracyMeters } : {}),
      ...(gps.mocked !== undefined ? { mocked: gps.mocked } : {}),
    },
  };
  return runWithAttestedRequest(payload, async (attestation, initiatingUserId) => {
    const supabase = requireSupabase();
    const { data, error } = await supabase.functions.invoke("gps-heartbeat", {
      method: "POST",
      body: { ...payload, attestation },
    });
    if (error) {
      const message = await extractFunctionErrorMessage(error, "Unable to record GPS heartbeat.");
      if (
        initiatingUserId &&
        attestation.keyId &&
        message.toLowerCase().includes("attestation key is not registered")
      ) {
        await clearStoredAppleAttestKey(initiatingUserId, attestation.keyId);
      }
      throw new Error(message);
    }
    const parsed = GpsHeartbeatResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("Invalid response from GPS heartbeat.");
    }
    return parsed.data;
  });
}

export async function notifyConnectionAccepted(connectionId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return;
  }
  await supabase.functions
    .invoke("notify-connection-event", {
      method: "POST",
      body: { connectionId, event: "accepted" },
    })
    .catch(() => undefined);
}

export async function updateWhatsappAlertsOptIn(userId: string, enabled: boolean): Promise<void> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("users")
    .update({ whatsapp_alerts_opt_in: enabled })
    .eq("id", userId)
    .select("id")
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Unable to update WhatsApp alert preference.");
  }
}

export async function sendLiveSmsOtp(rawPhone: string): Promise<string> {
  const normalized = normalizePhoneE164(rawPhone);
  if (!normalized) {
    throw new Error("Enter a valid phone number (e.g. +1 210 555 0199).");
  }

  const payload = { phone: normalized };
  await invokeAttestedEdgeFunction(
    "send-sms-otp",
    payload,
    SendSmsOtpResponseSchema,
    "Unable to send verification code.",
  );

  return normalized;
}

export async function fetchLiveCommunityPins(params?: {
  category?: CommunityPinCategory | null;
  center?: LatLng | null;
  radiusMeters?: number | null;
}): Promise<CommunityPin[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("list_community_pins", {
    p_category: params?.category ?? null,
    p_lat: params?.center?.lat ?? null,
    p_lng: params?.center?.lng ?? null,
    p_radius_meters: params?.radiusMeters ?? null,
  });
  if (error) {
    throw new Error(error.message);
  }
  const parsed = RpcCommunityPinRowsSchema.safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error("Received an unexpected community spots format.");
  }
  return parsed.data.map(mapRpcCommunityPinRowToPin);
}

export async function createLiveCommunityPin(
  payload: CreateCommunityPinPayload,
): Promise<CommunityPin> {
  const cleanPayload: Record<string, unknown> = {
    name: payload.name.trim(),
    category: payload.category,
    notes: payload.notes.trim(),
    lat: payload.lat,
    lng: payload.lng,
    ...(payload.neighborhoodName?.trim()
      ? { neighborhoodName: payload.neighborhoodName.trim() }
      : {}),
    ...(payload.addressLine?.trim() ? { addressLine: payload.addressLine.trim() } : {}),
  };

  const response = await invokeAttestedEdgeFunction(
    "create-community-pin",
    cleanPayload,
    CreateCommunityPinResponseSchema,
    "Unable to pin community spot right now.",
  );

  const pin = mapWebCommunityPinRowToPin(response.pin);
  return CommunityPinSchema.parse({
    ...pin,
    viewerHasEndorsed: true,
  });
}

export async function toggleLiveCommunityPinEndorsement(
  pinId: string,
): Promise<ToggleCommunityPinEndorsementResponse> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("toggle_community_pin_endorsement", {
    p_pin_id: pinId,
  });
  if (error) {
    throw new Error(error.message);
  }
  const row = Array.isArray(data) ? data[0] : data;
  const parsed = ToggleCommunityPinEndorsementResponseSchema.safeParse(row);
  if (!parsed.success) {
    throw new Error("Invalid endorsement response.");
  }
  return parsed.data;
}

export async function reportLiveCommunityPin(params: {
  pinId: string;
  reasonCode: CommunityPinReportReason;
  details?: string;
}): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("report_community_pin", {
    p_pin_id: params.pinId,
    p_reason_code: params.reasonCode,
    p_details: params.details?.trim() || null,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateLiveProfile(input: ProfileUpdateInput): Promise<UpdateMyProfileRpcRow> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("update_my_profile", {
    p_first_name: input.firstName,
    p_avatar_url: input.avatarUrl ?? null,
    p_age_bracket: input.ageBracket ?? null,
    p_interests: input.interests,
    p_bio: input.bio ?? null,
    p_years_in_metro: input.yearsInMetro ?? null,
    p_profession_field: input.professionField ?? null,
    p_alma_mater: input.almaMater ?? null,
    p_update_household: input.updateHousehold,
    p_display_label: input.displayLabel ?? null,
    p_life_stage: input.lifeStage ?? null,
  });

  if (error) {
    throw new Error(error.message);
  }

  const parsed = UpdateMyProfileRpcRowsSchema.safeParse(data ?? []);
  if (!parsed.success || !parsed.data[0]) {
    throw new Error("Received an unexpected profile update response.");
  }

  return parsed.data[0];
}
