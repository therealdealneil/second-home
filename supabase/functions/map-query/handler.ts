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
  clampMapQueryRadii,
  MAP_QUERY_AUTH_RATE_LIMIT,
  MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
  MapQueryRequestSchema,
} from "../_shared/validation.ts";

export type MapQueryDeps = {
  db: Pick<EdgeDbAdapter, "getAuthUser" | "findMatchingHouseholds">;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit">;
  nowMs?: () => number;
};

export function createMapQueryHandler(deps: MapQueryDeps) {
  return async function handleMapQuery(req: Request): Promise<Response> {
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

    const nowMs = (deps.nowMs ?? Date.now)();
    let rateResult: SlidingWindowResult;
    try {
      rateResult = await deps.redis.slidingWindowLimit(
        `rl:map_query:user:${authUser.id}`,
        MAP_QUERY_AUTH_RATE_LIMIT,
        MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
        nowMs,
      );
    } catch {
      return errorResponse(503, "rate_limit_unavailable", "Unable to process request right now.");
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        MAP_QUERY_AUTH_RATE_LIMIT,
        rateResult,
        nowMs,
        "Too many map queries. Please slow down and try again shortly.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(MAP_QUERY_AUTH_RATE_LIMIT, rateResult);

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = MapQueryRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid map query parameters.";
      return errorResponse(400, "invalid_request", firstIssue, {}, rateHeaders);
    }

    const { currentRadiusMeters, hometownRadiusMeters } = clampMapQueryRadii({
      currentRadiusMeters: parsed.data.currentRadiusMeters,
      hometownRadiusMeters: parsed.data.hometownRadiusMeters,
    });

    try {
      const households = await deps.db.findMatchingHouseholds(token, {
        currentLng: parsed.data.currentLng,
        currentLat: parsed.data.currentLat,
        currentRadiusMeters,
        hometownLng: parsed.data.hometownLng ?? null,
        hometownLat: parsed.data.hometownLat ?? null,
        hometownRadiusMeters,
        ageBrackets: parsed.data.ageBrackets ?? null,
        lifeStages: parsed.data.lifeStages ?? null,
      });

      return jsonResponse(
        {
          households,
          count: households.length,
        },
        200,
        rateHeaders,
      );
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to query matching households right now.",
        {},
        rateHeaders,
      );
    }
  };
}
