import { sha256Hex } from "../_shared/attestation.ts";
import { isPointInGreaterSanAntonio } from "../_shared/geo.ts";
import {
  errorResponse,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";
import {
  buildRateLimitHeaders,
  extractClientIp,
  rateLimitExceededResponse,
} from "../_shared/rateLimit.ts";
import type { SlidingWindowResult, UpstashRedisClient } from "../_shared/redis.ts";
import type { EdgeDbAdapter } from "../_shared/supabase.ts";
import {
  BLURRED_PREVIEW_RATE_LIMIT,
  BlurredPreviewRequestSchema,
  clampMapQueryRadii,
  MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
} from "../_shared/validation.ts";

export type BlurredPreviewDeps = {
  db: Pick<EdgeDbAdapter, "getGujaratLocation" | "getBlurredMatchPreview">;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit">;
  nowMs?: () => number;
};

export function createBlurredPreviewHandler(deps: BlurredPreviewDeps) {
  return async function handleBlurredPreview(req: Request): Promise<Response> {
    const preflight = handleCorsPreflight(req);
    if (preflight) {
      return preflight;
    }

    if (req.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Method not allowed.");
    }

    const clientIp = extractClientIp(req);
    const ipHash = await sha256Hex(clientIp);
    const nowMs = (deps.nowMs ?? Date.now)();

    let rateResult: SlidingWindowResult;
    try {
      rateResult = await deps.redis.slidingWindowLimit(
        `rl:blurred_preview:ip:${ipHash}`,
        BLURRED_PREVIEW_RATE_LIMIT,
        MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
        nowMs,
      );
    } catch {
      return errorResponse(503, "rate_limit_unavailable", "Unable to process request right now.");
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        BLURRED_PREVIEW_RATE_LIMIT,
        rateResult,
        nowMs,
        "Too many preview requests. Please wait a moment and try again.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(BLURRED_PREVIEW_RATE_LIMIT, rateResult);

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = BlurredPreviewRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid blurred preview parameters.";
      return errorResponse(400, "invalid_request", firstIssue, {}, rateHeaders);
    }

    if (
      !isPointInGreaterSanAntonio({
        lat: parsed.data.currentLat,
        lng: parsed.data.currentLng,
      })
    ) {
      return errorResponse(
        422,
        "outside_san_antonio",
        "We're currently live in Greater San Antonio! Join the waitlist for your city.",
        { waitlistEligible: true },
        rateHeaders,
      );
    }

    let hometownLat = parsed.data.hometownLat ?? null;
    let hometownLng = parsed.data.hometownLng ?? null;
    let hometownRadiusInput = parsed.data.hometownRadiusMeters ?? null;

    if (parsed.data.hometownLocationId) {
      let location: Awaited<ReturnType<typeof deps.db.getGujaratLocation>>;
      try {
        location = await deps.db.getGujaratLocation(parsed.data.hometownLocationId);
      } catch {
        return errorResponse(
          503,
          "service_unavailable",
          "Unable to resolve Gujarat location right now.",
          {},
          rateHeaders,
        );
      }
      if (!location) {
        return errorResponse(
          400,
          "invalid_hometown_location",
          "Selected Gujarat hometown was not found.",
          {},
          rateHeaders,
        );
      }
      hometownLat = location.lat;
      hometownLng = location.lng;
    }

    if (hometownRadiusInput === null && hometownLat !== null && hometownLng !== null) {
      hometownRadiusInput = 24_140.16;
    }

    const { currentRadiusMeters, hometownRadiusMeters } = clampMapQueryRadii({
      currentRadiusMeters: parsed.data.currentRadiusMeters,
      hometownRadiusMeters: hometownRadiusInput,
    });

    try {
      const preview = await deps.db.getBlurredMatchPreview({
        currentLng: parsed.data.currentLng,
        currentLat: parsed.data.currentLat,
        currentRadiusMeters,
        hometownLng,
        hometownLat,
        hometownRadiusMeters,
      });

      return jsonResponse(preview, 200, rateHeaders);
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to load match preview right now.",
        {},
        rateHeaders,
      );
    }
  };
}
