import { sha256Hex } from "../_shared/attestation.ts";
import { errorResponse, handleCorsPreflight, jsonResponse } from "../_shared/http.ts";
import {
  buildRateLimitHeaders,
  extractTrustedWebClientIp,
  rateLimitExceededResponse,
} from "../_shared/rateLimit.ts";
import type { SlidingWindowResult, UpstashRedisClient } from "../_shared/redis.ts";
import type { EdgeDbAdapter } from "../_shared/supabase.ts";
import {
  MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
  MAP_QUERY_WEB_ANON_RATE_LIMIT,
  WebCommunityPinsQuerySchema,
} from "../_shared/validation.ts";

export type WebCommunityPinsDeps = {
  db: Pick<EdgeDbAdapter, "getWebCommunityPins">;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit">;
  trustedProxySecret?: string;
  nowMs?: () => number;
};

export function createWebCommunityPinsHandler(deps: WebCommunityPinsDeps) {
  return async function handleWebCommunityPins(req: Request): Promise<Response> {
    const preflight = handleCorsPreflight(req);
    if (preflight) {
      return preflight;
    }

    if (req.method !== "GET") {
      return errorResponse(405, "method_not_allowed", "Method not allowed.");
    }

    const clientIp = extractTrustedWebClientIp(req, deps.trustedProxySecret);
    const ipHash = await sha256Hex(clientIp);
    const nowMs = (deps.nowMs ?? Date.now)();

    let rateResult: SlidingWindowResult;
    try {
      rateResult = await deps.redis.slidingWindowLimit(
        `rl:community_pins:ip:${ipHash}`,
        MAP_QUERY_WEB_ANON_RATE_LIMIT,
        MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
        nowMs,
      );
    } catch {
      return errorResponse(503, "rate_limit_unavailable", "Unable to process request right now.");
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        MAP_QUERY_WEB_ANON_RATE_LIMIT,
        rateResult,
        nowMs,
        "Too many spot requests. Please wait a moment and try again.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(MAP_QUERY_WEB_ANON_RATE_LIMIT, rateResult);
    const url = new URL(req.url);
    const rawCategory = url.searchParams.get("category");
    const parsedQuery = WebCommunityPinsQuerySchema.safeParse(
      rawCategory === null || rawCategory === "" ? {} : { category: rawCategory },
    );
    if (!parsedQuery.success) {
      const firstIssue = parsedQuery.error.issues[0]?.message ?? "Invalid category filter.";
      return errorResponse(400, "invalid_request", firstIssue, {}, rateHeaders);
    }

    try {
      const pins = await deps.db.getWebCommunityPins({
        category: parsedQuery.data.category,
      });
      return jsonResponse({ pins, count: pins.length }, 200, rateHeaders);
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to load community spots right now.",
        {},
        rateHeaders,
      );
    }
  };
}
