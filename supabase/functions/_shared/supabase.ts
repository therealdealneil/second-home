import { createClient } from "@supabase/supabase-js";
import { formatWktPoint, parsePostgisPoint, type LatLng } from "./geo.ts";
import { PhoneE164Schema } from "./validation.ts";

export type AuthUser = {
  id: string;
  phone: string | null;
};

export type GujaratLocationRow = {
  id: string;
  display_name: string;
  district: string;
  lat: number;
  lng: number;
};

export type HouseholdRow = {
  id: string;
  display_label: string | null;
  life_stage: string | null;
  exact_current_geog: unknown;
  public_current_geog: unknown;
  h3_index_res7: string;
  neighborhood_name: string | null;
  invite_code: string;
  is_verified_local: boolean;
};

export type UserProfileRow = {
  id: string;
  household_id: string;
  status: "quarantined" | "active" | "paused" | "suspended";
  last_verified_at: string | null;
  pin_locked_until?: string | null;
  last_gps_lat?: number | null;
  last_gps_lng?: number | null;
  last_gps_at?: string | null;
};

export type MatchingHouseholdMemberRow = {
  user_id: string;
  first_name: string;
  avatar_url: string | null;
  age_bracket: string | null;
  hometown_name: string;
  hometown_district: string;
  hometown_lat: number;
  hometown_lng: number;
  vouch_count: number;
  interests: string[];
};

export type MatchingHouseholdRow = {
  household_id: string;
  display_label: string | null;
  life_stage: string | null;
  neighborhood_name: string | null;
  is_verified_local: boolean;
  public_lng: number;
  public_lat: number;
  distance_meters: number;
  members: MatchingHouseholdMemberRow[];
};

export type WebH3DensityRow = {
  h3_index_res7: string;
  hometown_district: string;
  household_count: number;
};

export type WebH3CellTotalRow = {
  h3_index_res7: string;
  household_count: number;
};

export type BlurredPreviewPin = {
  public_lat: number;
  public_lng: number;
  member_count: number;
};

export type BlurredPreviewResult = {
  exactMatchCount: number;
  nearby2MiCount: number;
  totalCount: number;
  usedAllGujaratFallback: boolean;
  effectiveRadiusMeters: number;
  blurredPins: BlurredPreviewPin[];
};

export type UserTrustFlags = {
  isVerifiedLocal: boolean;
  isHometownVisitVerified: boolean;
};

export type WebCommunityPinRecord = {
  id: string;
  name: string;
  category: string;
  neighborhood_name: string;
  address_line: string | null;
  notes: string;
  lat: number;
  lng: number;
  endorsement_count: number;
  created_at: string;
};

export type CreatedCommunityPinRecord = WebCommunityPinRecord;

export type TriggerPhoneOtpResult =
  | { ok: true }
  | {
      ok: false;
      status: 400 | 401 | 422 | 429 | 503;
      error: string;
      message: string;
    };

export interface EdgeDbAdapter {
  getAuthUser(jwt: string): Promise<AuthUser | null>;
  getUserProfile(userId: string): Promise<UserProfileRow | null>;
  getGujaratLocation(locationId: string): Promise<GujaratLocationRow | null>;
  createHouseholdWithAdmin(input: {
    displayLabel: string | null;
    lifeStage: string | null;
    exactPoint: LatLng;
    publicPoint: LatLng;
    h3IndexRes7: string;
    neighborhoodName: string;
    userId: string;
    firstName: string;
    avatarUrl: string | null;
    phoneE164: string;
    ageBracket: string | null;
    hometownName: string;
    hometownDistrict: string;
    hometownPoint: LatLng;
    interests: string[];
    status: "quarantined" | "active";
    whatsappAlertsOptIn: boolean;
    lastVerifiedAt: string;
  }): Promise<{
    id: string;
    display_label: string | null;
    life_stage: string | null;
    h3_index_res7: string;
    neighborhood_name: string | null;
    invite_code: string;
    is_verified_local: boolean;
  }>;
  updateHouseholdLocationAtomic(input: {
    userId: string;
    exactPoint: LatLng;
    publicPoint: LatLng;
    h3IndexRes7: string;
    neighborhoodName: string;
    accountStatus: "quarantined" | "active";
    nowIso: string;
  }): Promise<{
    household_id: string;
    neighborhood_name: string | null;
    h3_index_res7: string;
    public_lat: number;
    public_lng: number;
    is_verified_local: boolean;
    location_updated_at: string;
  }>;
  createUserProfile(input: {
    id: string;
    householdId: string;
    isHouseholdAdmin: boolean;
    firstName: string;
    avatarUrl: string | null;
    phoneE164: string;
    ageBracket: string | null;
    hometownName: string;
    hometownDistrict: string;
    hometownPoint: LatLng;
    interests: string[];
    status: "quarantined" | "active";
    whatsappAlertsOptIn: boolean;
    lastVerifiedAt: string;
    lastGpsPoint?: LatLng;
  }): Promise<void>;
  getHouseholdByInviteCode(inviteCode: string): Promise<HouseholdRow | null>;
  getHouseholdExactPoint(householdId: string): Promise<LatLng | null>;
  isHouseholdVerifiedLocal(householdId: string): Promise<boolean>;
  hasBlockedConnectionWithHousehold(userId: string, targetHouseholdId: string): Promise<boolean>;
  hasExistingActiveOrPendingConnection(userA: string, userB: string): Promise<boolean>;
  createConnectionRequest(input: {
    requesterId: string;
    recipientId: string;
    icebreakerText: string | null;
    relationshipType: "neighbor_intro" | "known_friend";
  }): Promise<{ id: string; createdAt: string }>;
  findMatchingHouseholds(
    jwt: string,
    params: {
      currentLng: number;
      currentLat: number;
      currentRadiusMeters: number;
      hometownLng: number | null;
      hometownLat: number | null;
      hometownRadiusMeters: number | null;
      ageBrackets: string[] | null;
      lifeStages: string[] | null;
    },
  ): Promise<MatchingHouseholdRow[]>;
  getWebH3Density(options?: { district?: string }): Promise<WebH3DensityRow[]>;
  getWebH3CellTotals(): Promise<WebH3CellTotalRow[]>;
  triggerPhoneChangeOtp(jwt: string, phoneE164: string): Promise<TriggerPhoneOtpResult>;
  getUserHometownPoint(userId: string): Promise<LatLng | null>;
  getUserTrustFlags(userId: string): Promise<UserTrustFlags>;
  quarantineUser(userId: string): Promise<void>;
  setUserPinLock(userId: string, lockedUntilIso: string): Promise<void>;
  setUserLastGps(userId: string, fix: LatLng, recordedAtIso: string): Promise<void>;
  recordGpsHeartbeat(input: {
    userId: string;
    householdId: string;
    heartbeatType: "san_antonio_local" | "hometown_visit";
    distanceMeters: number;
    recordedAt: string;
    fixPoint?: LatLng;
  }): Promise<UserTrustFlags>;
  getBlurredMatchPreview(params: {
    currentLng: number;
    currentLat: number;
    currentRadiusMeters: number;
    hometownLng: number | null;
    hometownLat: number | null;
    hometownRadiusMeters: number | null;
  }): Promise<BlurredPreviewResult>;
  createWaitlistSignup(input: {
    metro: string;
    customCity: string | null;
    resolvedCity: string;
    contact: string;
    source: "mobile" | "web";
    userId: string | null;
  }): Promise<{ id: string; alreadySignedUp: boolean }>;
  createCommunityPin(input: {
    createdBy: string;
    name: string;
    category: string;
    neighborhoodName: string;
    addressLine: string | null;
    notes: string;
    lat: number;
    lng: number;
  }): Promise<CreatedCommunityPinRecord>;
  getWebCommunityPins(options?: { category?: string }): Promise<WebCommunityPinRecord[]>;
}

export function normalizeE164Phone(raw: string | undefined | null): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  const withPlus = trimmed.startsWith("+") ? trimmed : `+${trimmed}`;
  const parsed = PhoneE164Schema.safeParse(withPlus);
  return parsed.success ? parsed.data : null;
}

export function createEdgeDbAdapter(
  supabaseUrl: string,
  serviceRoleKey: string,
  supabaseAnonKey?: string,
  fetchImpl: typeof fetch = fetch,
): EdgeDbAdapter {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  const baseUrl = supabaseUrl.replace(/\/+$/, "");

  return {
    async getAuthUser(jwt: string): Promise<AuthUser | null> {
      const { data, error } = await client.auth.getUser(jwt);
      if (error) {
        const status = (error as { status?: number }).status;
        const name = (error as { name?: string }).name ?? "";
        const isInfrastructureError =
          name === "AuthRetryableFetchError" ||
          status === undefined ||
          status === 0 ||
          status >= 500;
        if (isInfrastructureError) {
          throw new Error(`getAuthUser unavailable: ${status ?? name}`);
        }
        return null;
      }
      if (!data.user) {
        return null;
      }
      return {
        id: data.user.id,
        phone: normalizeE164Phone(data.user.phone),
      };
    },

    async getUserProfile(userId: string): Promise<UserProfileRow | null> {
      const { data, error } = await client
        .from("users")
        .select(
          "id, household_id, status, last_verified_at, pin_locked_until, last_gps_lat, last_gps_lng, last_gps_at",
        )
        .eq("id", userId)
        .maybeSingle();
      if (error) {
        throw new Error(`getUserProfile failed: ${error.code ?? "unknown"}`);
      }
      return (data as UserProfileRow | null) ?? null;
    },

    async getGujaratLocation(locationId: string): Promise<GujaratLocationRow | null> {
      const { data, error } = await client
        .from("gujarat_locations")
        .select("id, display_name, district, lat, lng")
        .eq("id", locationId)
        .maybeSingle();
      if (error) {
        throw new Error(`getGujaratLocation failed: ${error.code ?? "unknown"}`);
      }
      return (data as GujaratLocationRow | null) ?? null;
    },

    async createHouseholdWithAdmin(input) {
      const { data, error } = await client.rpc("create_household_with_admin", {
        p_display_label: input.displayLabel,
        p_life_stage: input.lifeStage,
        p_exact_lng: input.exactPoint.lng,
        p_exact_lat: input.exactPoint.lat,
        p_public_lng: input.publicPoint.lng,
        p_public_lat: input.publicPoint.lat,
        p_h3_index_res7: input.h3IndexRes7,
        p_neighborhood_name: input.neighborhoodName,
        p_user_id: input.userId,
        p_first_name: input.firstName,
        p_avatar_url: input.avatarUrl,
        p_phone_e164: input.phoneE164,
        p_age_bracket: input.ageBracket,
        p_hometown_name: input.hometownName,
        p_hometown_district: input.hometownDistrict,
        p_hometown_lng: input.hometownPoint.lng,
        p_hometown_lat: input.hometownPoint.lat,
        p_interests: input.interests,
        p_status: input.status,
        p_whatsapp_alerts_opt_in: input.whatsappAlertsOptIn,
        p_last_verified_at: input.lastVerifiedAt,
      });
      if (error) {
        const err = new Error(
          `createHouseholdWithAdmin failed: ${error.code ?? "unknown"}`,
        ) as Error & {
          code?: string;
          details?: string;
          hint?: string;
          messageDetail?: string;
        };
        err.code = error.code;
        err.details = error.details;
        err.hint = error.hint;
        err.messageDetail = error.message;
        throw err;
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        throw new Error("createHouseholdWithAdmin returned no row");
      }
      return row as {
        id: string;
        display_label: string | null;
        life_stage: string | null;
        h3_index_res7: string;
        neighborhood_name: string | null;
        invite_code: string;
        is_verified_local: boolean;
      };
    },

    async updateHouseholdLocationAtomic(input) {
      const { data, error } = await client.rpc("update_household_location_atomic", {
        p_user_id: input.userId,
        p_exact_lng: input.exactPoint.lng,
        p_exact_lat: input.exactPoint.lat,
        p_public_lng: input.publicPoint.lng,
        p_public_lat: input.publicPoint.lat,
        p_h3_index_res7: input.h3IndexRes7,
        p_neighborhood_name: input.neighborhoodName,
        p_account_status: input.accountStatus,
        p_now: input.nowIso,
      });
      if (error) {
        throw new Error(error.message);
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        throw new Error("updateHouseholdLocationAtomic returned no row");
      }
      return row as {
        household_id: string;
        neighborhood_name: string | null;
        h3_index_res7: string;
        public_lat: number;
        public_lng: number;
        is_verified_local: boolean;
        location_updated_at: string;
      };
    },

    async createUserProfile(input): Promise<void> {
      const { error } = await client.from("users").insert({
        id: input.id,
        household_id: input.householdId,
        is_household_admin: input.isHouseholdAdmin,
        first_name: input.firstName,
        avatar_url: input.avatarUrl,
        phone_e164: input.phoneE164,
        age_bracket: input.ageBracket,
        hometown_name: input.hometownName,
        hometown_district: input.hometownDistrict,
        hometown_geog: formatWktPoint(input.hometownPoint),
        interests: input.interests,
        status: input.status,
        whatsapp_alerts_opt_in: input.whatsappAlertsOptIn,
        last_verified_at: input.lastVerifiedAt,
        ...(input.lastGpsPoint
          ? {
              last_gps_lat: input.lastGpsPoint.lat,
              last_gps_lng: input.lastGpsPoint.lng,
              last_gps_at: input.lastVerifiedAt,
            }
          : {}),
      });
      if (error) {
        const err = new Error(`createUserProfile failed: ${error.code ?? "unknown"}`) as Error & {
          code?: string;
          details?: string;
          messageDetail?: string;
        };
        err.code = error.code;
        err.details = error.details;
        err.messageDetail = error.message;
        throw err;
      }
    },

    async getHouseholdByInviteCode(inviteCode: string): Promise<HouseholdRow | null> {
      const { data, error } = await client
        .from("households")
        .select(
          "id, display_label, life_stage, exact_current_geog, public_current_geog, h3_index_res7, neighborhood_name, invite_code, is_verified_local",
        )
        .eq("invite_code", inviteCode)
        .maybeSingle();
      if (error) {
        throw new Error(`getHouseholdByInviteCode failed: ${error.code ?? "unknown"}`);
      }
      return (data as HouseholdRow | null) ?? null;
    },

    async getHouseholdExactPoint(householdId: string): Promise<LatLng | null> {
      const { data, error } = await client
        .from("households")
        .select("exact_current_geog")
        .eq("id", householdId)
        .maybeSingle();
      if (error) {
        throw new Error(`getHouseholdExactPoint failed: ${error.code ?? "unknown"}`);
      }
      if (!data) {
        return null;
      }
      return parsePostgisPoint((data as { exact_current_geog?: unknown }).exact_current_geog);
    },

    async isHouseholdVerifiedLocal(householdId: string): Promise<boolean> {
      const { data, error } = await client
        .from("households")
        .select("is_verified_local")
        .eq("id", householdId)
        .maybeSingle();
      if (error || !data) {
        return false;
      }
      return Boolean((data as { is_verified_local?: boolean }).is_verified_local);
    },

    async hasBlockedConnectionWithHousehold(
      userId: string,
      targetHouseholdId: string,
    ): Promise<boolean> {
      const { data: members, error: membersErr } = await client
        .from("users")
        .select("id")
        .eq("household_id", targetHouseholdId);
      if (membersErr) {
        throw new Error(
          `hasBlockedConnectionWithHousehold failed: ${membersErr.code ?? "unknown"}`,
        );
      }
      if (!members || members.length === 0) {
        return false;
      }
      const memberIds = (members as Array<{ id: string }>).map((m) => m.id);
      const idList = memberIds.join(",");
      const { data: blocked, error: blockErr } = await client
        .from("connections")
        .select("id")
        .eq("status", "blocked")
        .or(
          `and(requester_id.eq.${userId},recipient_id.in.(${idList})),and(recipient_id.eq.${userId},requester_id.in.(${idList}))`,
        )
        .limit(1);
      if (blockErr) {
        throw new Error(`hasBlockedConnectionWithHousehold failed: ${blockErr.code ?? "unknown"}`);
      }
      return Array.isArray(blocked) && blocked.length > 0;
    },

    async hasExistingActiveOrPendingConnection(userA: string, userB: string): Promise<boolean> {
      const { data, error } = await client
        .from("connections")
        .select("id")
        .in("status", ["pending", "accepted"])
        .or(
          `and(requester_id.eq.${userA},recipient_id.eq.${userB}),and(requester_id.eq.${userB},recipient_id.eq.${userA})`,
        )
        .limit(1);
      if (error) {
        throw new Error(`hasExistingActiveOrPendingConnection failed: ${error.code ?? "unknown"}`);
      }
      return Array.isArray(data) && data.length > 0;
    },

    async createConnectionRequest(input): Promise<{ id: string; createdAt: string }> {
      const { data, error } = await client
        .from("connections")
        .insert({
          requester_id: input.requesterId,
          recipient_id: input.recipientId,
          icebreaker_text: input.icebreakerText,
          relationship_type: input.relationshipType,
          status: "pending",
        })
        .select("id, created_at")
        .single();
      if (error || !data) {
        const err = new Error(
          `createConnectionRequest failed: ${error?.code ?? "unknown"}`,
        ) as Error & { code?: string };
        err.code = error?.code;
        throw err;
      }
      const row = data as { id: string; created_at: string };
      return { id: row.id, createdAt: row.created_at };
    },

    async findMatchingHouseholds(jwt, params): Promise<MatchingHouseholdRow[]> {
      if (!supabaseAnonKey) {
        throw new Error("SUPABASE_ANON_KEY is required for findMatchingHouseholds");
      }
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: {
          headers: {
            Authorization: `Bearer ${jwt}`,
          },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });

      const { data, error } = await userClient.rpc("find_matching_households", {
        p_current_lng: params.currentLng,
        p_current_lat: params.currentLat,
        p_current_radius_meters: params.currentRadiusMeters,
        p_hometown_lng: params.hometownLng,
        p_hometown_lat: params.hometownLat,
        p_hometown_radius_meters: params.hometownRadiusMeters,
        p_age_brackets: params.ageBrackets,
        p_life_stages: params.lifeStages,
      });

      if (error) {
        throw new Error(`findMatchingHouseholds failed: ${error.code ?? "unknown"}`);
      }

      return Array.isArray(data) ? (data as MatchingHouseholdRow[]) : [];
    },

    async getWebH3Density(options): Promise<WebH3DensityRow[]> {
      let query = client
        .from("web_h3_density_view")
        .select("h3_index_res7, hometown_district, household_count")
        .gte("household_count", 2)
        .order("household_count", { ascending: false })
        .limit(1000);

      if (options?.district) {
        query = query.eq("hometown_district", options.district);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(`getWebH3Density failed: ${error.code ?? "unknown"}`);
      }

      return Array.isArray(data)
        ? (data as WebH3DensityRow[]).filter((row) => Number(row.household_count) >= 2)
        : [];
    },

    async getWebH3CellTotals(): Promise<WebH3CellTotalRow[]> {
      const { data, error } = await client
        .from("web_h3_cell_totals_view")
        .select("h3_index_res7, household_count")
        .gte("household_count", 2)
        .order("household_count", { ascending: false })
        .limit(1000);

      if (error) {
        throw new Error(`getWebH3CellTotals failed: ${error.code ?? "unknown"}`);
      }

      return Array.isArray(data)
        ? (data as WebH3CellTotalRow[]).filter((row) => Number(row.household_count) >= 2)
        : [];
    },

    async triggerPhoneChangeOtp(jwt: string, phoneE164: string): Promise<TriggerPhoneOtpResult> {
      if (!supabaseAnonKey) {
        throw new Error("SUPABASE_ANON_KEY is required for triggerPhoneChangeOtp");
      }

      let res: Response;
      try {
        res = await fetchImpl(`${baseUrl}/auth/v1/user`, {
          method: "PUT",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${jwt}`,
            apikey: supabaseAnonKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ phone: phoneE164 }),
        });
      } catch {
        return {
          ok: false,
          status: 503,
          error: "otp_service_unavailable",
          message: "Unable to send verification code right now.",
        };
      }

      if (res.ok) {
        return { ok: true };
      }

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: 401,
          error: "unauthorized",
          message: "Invalid or expired session.",
        };
      }

      if (res.status === 429) {
        return {
          ok: false,
          status: 429,
          error: "otp_provider_rate_limited",
          message: "Too many verification code requests. Please try again later.",
        };
      }

      if (res.status === 400 || res.status === 422) {
        return {
          ok: false,
          status: 422,
          error: "invalid_phone_request",
          message: "Unable to send verification code to this phone number.",
        };
      }

      return {
        ok: false,
        status: 503,
        error: "otp_service_unavailable",
        message: "Unable to send verification code right now.",
      };
    },

    async getUserHometownPoint(userId: string): Promise<LatLng | null> {
      const { data, error } = await client
        .from("users")
        .select("hometown_geog")
        .eq("id", userId)
        .maybeSingle();
      if (error) {
        throw new Error(`getUserHometownPoint failed: ${error.code ?? "unknown"}`);
      }
      if (!data) {
        return null;
      }
      return parsePostgisPoint((data as { hometown_geog?: unknown }).hometown_geog);
    },

    async getUserTrustFlags(userId: string): Promise<UserTrustFlags> {
      const { data, error } = await client
        .from("users")
        .select("is_hometown_visit_verified, household:households(is_verified_local)")
        .eq("id", userId)
        .maybeSingle();
      if (error) {
        throw new Error(`getUserTrustFlags failed: ${error.code ?? "unknown"}`);
      }
      if (!data) {
        return { isVerifiedLocal: false, isHometownVisitVerified: false };
      }
      const row = data as {
        is_hometown_visit_verified?: boolean;
        household?: { is_verified_local?: boolean } | Array<{ is_verified_local?: boolean }> | null;
      };
      const hh = Array.isArray(row.household) ? row.household[0] : row.household;
      return {
        isVerifiedLocal: Boolean(hh?.is_verified_local),
        isHometownVisitVerified: Boolean(row.is_hometown_visit_verified),
      };
    },

    async quarantineUser(userId: string): Promise<void> {
      const { error } = await client
        .from("users")
        .update({ status: "quarantined" })
        .eq("id", userId)
        .in("status", ["active", "paused"]);
      if (error) {
        throw new Error(`quarantineUser failed: ${error.code ?? "unknown"}`);
      }
    },

    async setUserPinLock(userId: string, lockedUntilIso: string): Promise<void> {
      const { error } = await client
        .from("users")
        .update({ pin_locked_until: lockedUntilIso })
        .eq("id", userId);
      if (error) {
        throw new Error(`setUserPinLock failed: ${error.code ?? "unknown"}`);
      }
    },

    async setUserLastGps(userId: string, fix: LatLng, recordedAtIso: string): Promise<void> {
      const { error } = await client
        .from("users")
        .update({
          last_gps_lat: fix.lat,
          last_gps_lng: fix.lng,
          last_gps_at: recordedAtIso,
        })
        .eq("id", userId)
        .or(`last_gps_at.is.null,last_gps_at.lte.${recordedAtIso}`);
      if (error) {
        throw new Error(`setUserLastGps failed: ${error.code ?? "unknown"}`);
      }
    },

    async recordGpsHeartbeat(input): Promise<UserTrustFlags> {
      const { data, error } = await client.rpc("record_gps_heartbeat_v2", {
        p_user_id: input.userId,
        p_household_id: input.householdId,
        p_heartbeat_type: input.heartbeatType,
        p_distance_meters: input.distanceMeters,
        p_recorded_at: input.recordedAt,
        p_fix_lat: input.fixPoint?.lat ?? null,
        p_fix_lng: input.fixPoint?.lng ?? null,
      });
      if (error) {
        throw new Error(`recordGpsHeartbeat failed: ${error.code ?? "unknown"}`);
      }
      const row = (Array.isArray(data) ? data[0] : data) as {
        is_verified_local?: boolean;
        is_hometown_visit_verified?: boolean;
      } | null;
      return {
        isVerifiedLocal: Boolean(row?.is_verified_local),
        isHometownVisitVerified: Boolean(row?.is_hometown_visit_verified),
      };
    },

    async getBlurredMatchPreview(params): Promise<BlurredPreviewResult> {
      const { data, error } = await client.rpc("get_blurred_match_preview", {
        p_current_lng: params.currentLng,
        p_current_lat: params.currentLat,
        p_current_radius_meters: params.currentRadiusMeters,
        p_hometown_lng: params.hometownLng,
        p_hometown_lat: params.hometownLat,
        p_hometown_radius_meters: params.hometownRadiusMeters,
      });
      if (error) {
        throw new Error(`getBlurredMatchPreview failed: ${error.code ?? "unknown"}`);
      }
      const row = (Array.isArray(data) ? data[0] : data) as {
        exact_match_count?: number;
        nearby_2mi_count?: number;
        total_count?: number;
        used_all_gujarat_fallback?: boolean;
        effective_radius_meters?: number;
        blurred_pins?: BlurredPreviewPin[];
      } | null;

      return {
        exactMatchCount: Number(row?.exact_match_count ?? 0),
        nearby2MiCount: Number(row?.nearby_2mi_count ?? 0),
        totalCount: Number(row?.total_count ?? 0),
        usedAllGujaratFallback: Boolean(row?.used_all_gujarat_fallback),
        effectiveRadiusMeters: Number(row?.effective_radius_meters ?? params.currentRadiusMeters),
        blurredPins: Array.isArray(row?.blurred_pins) ? row.blurred_pins : [],
      };
    },

    async createWaitlistSignup(input): Promise<{ id: string; alreadySignedUp: boolean }> {
      const { data, error } = await client
        .from("waitlist_signups")
        .insert({
          metro: input.metro,
          custom_city: input.customCity,
          resolved_city: input.resolvedCity,
          contact: input.contact,
          source: input.source,
          user_id: input.userId,
        })
        .select("id")
        .single();

      if (!error && data) {
        return { id: (data as { id: string }).id, alreadySignedUp: false };
      }

      if (error?.code === "23505") {
        const { data: existing, error: fetchError } = await client
          .from("waitlist_signups")
          .select("id")
          .eq("contact", input.contact)
          .eq("resolved_city", input.resolvedCity)
          .single();
        if (fetchError || !existing) {
          throw new Error(`createWaitlistSignup lookup failed: ${fetchError?.code ?? "unknown"}`);
        }
        return { id: (existing as { id: string }).id, alreadySignedUp: true };
      }

      throw new Error(`createWaitlistSignup failed: ${error?.code ?? "unknown"}`);
    },

    async createCommunityPin(input): Promise<CreatedCommunityPinRecord> {
      const { data, error } = await client.rpc("create_community_pin_record", {
        p_created_by: input.createdBy,
        p_name: input.name,
        p_category: input.category,
        p_neighborhood_name: input.neighborhoodName,
        p_address_line: input.addressLine,
        p_notes: input.notes,
        p_lat: input.lat,
        p_lng: input.lng,
      });

      if (error) {
        if (error.message.includes("account_not_active")) {
          throw new Error("account_not_active");
        }
        if (error.message.includes("residential_address_not_allowed")) {
          throw new Error("residential_address_not_allowed");
        }
        if (error.message.includes("duplicate_community_pin")) {
          throw new Error("duplicate_community_pin");
        }
        throw new Error(`createCommunityPin failed: ${error.code ?? "unknown"}`);
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        throw new Error("createCommunityPin returned empty result");
      }
      return row as CreatedCommunityPinRecord;
    },

    async getWebCommunityPins(options?: { category?: string }): Promise<WebCommunityPinRecord[]> {
      let query = client
        .from("web_community_pins_view")
        .select(
          "id, name, category, neighborhood_name, address_line, notes, lat, lng, endorsement_count, created_at",
        )
        .order("endorsement_count", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(100);

      if (options?.category) {
        query = query.eq("category", options.category);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(`getWebCommunityPins failed: ${error.code ?? "unknown"}`);
      }

      return (data ?? []) as WebCommunityPinRecord[];
    },
  };
}
