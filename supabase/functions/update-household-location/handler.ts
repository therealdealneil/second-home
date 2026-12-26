import type { AttestationDeps } from "../_shared/attestation.ts";
import {
  computeStaticFuzzedPoint,
  cryptoRandomUnit,
  inferSanAntonioNeighborhood,
} from "../_shared/geo.ts";
import { recordLastGpsFix, runHouseholdGpsAndAttestationGate } from "../_shared/gpsGate.ts";
import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";
import type { UpstashRedisClient } from "../_shared/redis.ts";
import type { EdgeDbAdapter } from "../_shared/supabase.ts";
import { UpdateHouseholdLocationRequestSchema } from "../_shared/validation.ts";

export type UpdateHouseholdLocationDeps = {
  db: EdgeDbAdapter;
  redis: UpstashRedisClient;
  attestation: AttestationDeps;
  latLngToH3Res7: (lat: number, lng: number) => string;
  rng?: () => number;
  nowMs?: () => number;
};

export function createUpdateHouseholdLocationHandler(deps: UpdateHouseholdLocationDeps) {
  return async function handleUpdateHouseholdLocation(req: Request): Promise<Response> {
    const preflight = handleCorsPreflight(req);
    if (preflight) {
      return preflight;
    }

    if (req.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Method not allowed.");
    }

    const token = extractBearerToken(req);
    if (!token) {
      return errorResponse(401, "unauthorized", "Authentication required.");
    }

    let authUser: Awaited<ReturnType<typeof deps.db.getAuthUser>>;
    try {
      authUser = await deps.db.getAuthUser(token);
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to verify session.");
    }
    if (!authUser) {
      return errorResponse(401, "unauthorized", "Invalid or expired session.");
    }

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = UpdateHouseholdLocationRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse(400, "invalid_request", "Invalid location update payload.");
    }

    const rawBody = bodyResult.data as Record<string, unknown>;
    const { attestation: _att, ...payloadWithoutAttestation } = rawBody;
    void _att;

    const gate = await runHouseholdGpsAndAttestationGate({
      userId: authUser.id,
      phoneE164: authUser.phone,
      attestation: parsed.data.attestation,
      requestPayloadWithoutAttestation: payloadWithoutAttestation,
      gps: parsed.data.gps,
      deps: {
        db: deps.db,
        redis: deps.redis,
        attestation: deps.attestation,
        nowMs: deps.nowMs,
      },
    });
    if (!gate.ok) {
      return gate.response;
    }

    if (!gate.hasExistingProfile) {
      return errorResponse(404, "household_not_found", "No household found for this account.");
    }

    const exactPoint = { lat: parsed.data.gps.lat, lng: parsed.data.gps.lng };
    const { fuzzedCenter } = computeStaticFuzzedPoint(exactPoint, deps.rng ?? cryptoRandomUnit);
    const h3IndexRes7 = deps.latLngToH3Res7(fuzzedCenter.lat, fuzzedCenter.lng);
    const neighborhoodName = inferSanAntonioNeighborhood(fuzzedCenter);

    let updated: Awaited<ReturnType<typeof deps.db.updateHouseholdLocationAtomic>>;
    try {
      updated = await deps.db.updateHouseholdLocationAtomic({
        userId: authUser.id,
        exactPoint,
        publicPoint: fuzzedCenter,
        h3IndexRes7,
        neighborhoodName,
        accountStatus: gate.accountStatus,
        nowIso: new Date(gate.nowMs).toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (message.includes("LOCATION_COOLDOWN_ACTIVE")) {
        return errorResponse(
          429,
          "location_cooldown_active",
          "Your San Antonio household location can be updated once every 30 days.",
        );
      }
      if (message.includes("ADMIN_REQUIRED")) {
        return errorResponse(
          403,
          "admin_required",
          "Only the household admin can update the San Antonio location.",
        );
      }
      if (message.includes("ACCOUNT_SUSPENDED")) {
        return errorResponse(403, "account_suspended", "Account is not eligible.");
      }
      if (message.includes("HOUSEHOLD_NOT_FOUND") || message.includes("USER_NOT_FOUND")) {
        return errorResponse(404, "household_not_found", "No household found for this account.");
      }
      return errorResponse(500, "update_location_failed", "Unable to update household location.");
    }

    await recordLastGpsFix(deps.redis, authUser.id, exactPoint, gate.nowMs).catch(() => undefined);

    return jsonResponse(
      {
        householdId: updated.household_id,
        neighborhoodName: updated.neighborhood_name,
        h3IndexRes7: updated.h3_index_res7,
        publicLat: updated.public_lat,
        publicLng: updated.public_lng,
        isVerifiedLocal: updated.is_verified_local,
        locationUpdatedAt: updated.location_updated_at,
      },
      200,
    );
  };
}
