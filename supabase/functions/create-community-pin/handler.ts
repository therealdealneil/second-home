import { type AttestationDeps, verifyRequestAttestation } from "../_shared/attestation.ts";
import { inferSanAntonioNeighborhood, isPointInGreaterSanAntonio } from "../_shared/geo.ts";
import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";
import { buildRateLimitHeaders, rateLimitExceededResponse } from "../_shared/rateLimit.ts";
import type { SlidingWindowResult, UpstashRedisClient } from "../_shared/redis.ts";
import type { EdgeDbAdapter } from "../_shared/supabase.ts";
import {
  COMMUNITY_PIN_DAILY_LIMIT,
  COMMUNITY_PIN_WINDOW_SECONDS,
  CreateCommunityPinRequestSchema,
} from "../_shared/validation.ts";

export type CreateCommunityPinDeps = {
  db: Pick<EdgeDbAdapter, "getAuthUser" | "getUserProfile" | "createCommunityPin">;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit">;
  attestation: AttestationDeps;
  nowMs?: () => number;
};

export function createCreateCommunityPinHandler(deps: CreateCommunityPinDeps) {
  return async function handleCreateCommunityPin(req: Request): Promise<Response> {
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

    const parsed = CreateCommunityPinRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid community spot payload.";
      return errorResponse(400, "invalid_request", firstIssue);
    }

    const rawBody = bodyResult.data as Record<string, unknown>;
    const { attestation: _att, ...payloadWithoutAttestation } = rawBody;
    void _att;

    const attestationResult = await verifyRequestAttestation({
      userId: authUser.id,
      attestation: parsed.data.attestation,
      requestPayloadWithoutAttestation: payloadWithoutAttestation,
      deps: deps.attestation,
    });
    if (!attestationResult.ok) {
      return errorResponse(
        attestationResult.status,
        attestationResult.error,
        attestationResult.message,
      );
    }

    let profile: Awaited<ReturnType<typeof deps.db.getUserProfile>>;
    try {
      profile = await deps.db.getUserProfile(authUser.id);
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to verify account status.");
    }
    if (!profile || profile.status !== "active") {
      return errorResponse(
        403,
        "account_not_active",
        "Your account must be active before pinning community spots.",
      );
    }

    const coords = { lat: parsed.data.lat, lng: parsed.data.lng };
    if (!isPointInGreaterSanAntonio(coords)) {
      return errorResponse(
        422,
        "outside_san_antonio",
        "Community spots must be located within Greater San Antonio.",
      );
    }

    const nowMs = (deps.nowMs ?? Date.now)();
    let rateResult: SlidingWindowResult;
    try {
      rateResult = await deps.redis.slidingWindowLimit(
        `rl:community_pin:user:${authUser.id}`,
        COMMUNITY_PIN_DAILY_LIMIT,
        COMMUNITY_PIN_WINDOW_SECONDS,
        nowMs,
      );
    } catch {
      return errorResponse(503, "rate_limit_unavailable", "Unable to process request right now.");
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        COMMUNITY_PIN_DAILY_LIMIT,
        rateResult,
        nowMs,
        "Daily community spot limit reached. Please try again tomorrow.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(COMMUNITY_PIN_DAILY_LIMIT, rateResult);
    const neighborhoodName = parsed.data.neighborhoodName || inferSanAntonioNeighborhood(coords);

    try {
      const pin = await deps.db.createCommunityPin({
        createdBy: authUser.id,
        name: parsed.data.name,
        category: parsed.data.category,
        neighborhoodName,
        addressLine: parsed.data.addressLine ? parsed.data.addressLine : null,
        notes: parsed.data.notes,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
      });

      return jsonResponse({ pin }, 201, rateHeaders);
    } catch (err) {
      if (err instanceof Error && err.message === "account_not_active") {
        return errorResponse(
          403,
          "account_not_active",
          "Your account must be active before pinning community spots.",
          {},
          rateHeaders,
        );
      }
      if (err instanceof Error && err.message === "residential_address_not_allowed") {
        return errorResponse(
          422,
          "residential_address_not_allowed",
          "Community spots must be public venues, not your home address.",
          {},
          rateHeaders,
        );
      }
      if (err instanceof Error && err.message === "duplicate_community_pin") {
        return errorResponse(
          409,
          "duplicate_community_pin",
          "A spot with this name is already pinned nearby.",
          {},
          rateHeaders,
        );
      }
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to save community spot right now.",
        {},
        rateHeaders,
      );
    }
  };
}
