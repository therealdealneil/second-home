import { sha256Hex } from "../_shared/attestation.ts";
import {
  errorResponse,
  extractBearerToken,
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
  normalizeWaitlistContact,
  WAITLIST_RATE_LIMIT_PER_HOUR,
  WAITLIST_RATE_LIMIT_WINDOW_SECONDS,
  WaitlistSignupRequestSchema,
} from "../_shared/validation.ts";

export type WaitlistSignupDeps = {
  db: Pick<EdgeDbAdapter, "getAuthUser" | "createWaitlistSignup">;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit">;
  nowMs?: () => number;
};

export function createWaitlistSignupHandler(deps: WaitlistSignupDeps) {
  return async function handleWaitlistSignup(req: Request): Promise<Response> {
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
        `rl:waitlist:ip:${ipHash}`,
        WAITLIST_RATE_LIMIT_PER_HOUR,
        WAITLIST_RATE_LIMIT_WINDOW_SECONDS,
        nowMs,
      );
    } catch {
      return errorResponse(503, "rate_limit_unavailable", "Unable to process request right now.");
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        WAITLIST_RATE_LIMIT_PER_HOUR,
        rateResult,
        nowMs,
        "Too many waitlist submissions. Please try again later.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(WAITLIST_RATE_LIMIT_PER_HOUR, rateResult);

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = WaitlistSignupRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid waitlist signup details.";
      return errorResponse(400, "invalid_request", firstIssue, {}, rateHeaders);
    }

    let userId: string | null = null;
    const token = extractBearerToken(req);
    if (token) {
      try {
        const authUser = await deps.db.getAuthUser(token);
        userId = authUser?.id ?? null;
      } catch {
        userId = null;
      }
    }

    const customCity =
      parsed.data.metro === "Other" ? (parsed.data.customCity?.trim() ?? null) : null;
    const resolvedCity = customCity ?? parsed.data.metro;
    const normalizedContact = normalizeWaitlistContact(parsed.data.contact);

    try {
      const result = await deps.db.createWaitlistSignup({
        metro: parsed.data.metro,
        customCity,
        resolvedCity,
        contact: normalizedContact,
        source: parsed.data.source,
        userId,
      });

      return jsonResponse(
        {
          waitlistId: result.id,
          resolvedCity,
          alreadySignedUp: result.alreadySignedUp,
        },
        result.alreadySignedUp ? 200 : 201,
        rateHeaders,
      );
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to save waitlist signup right now.",
        {},
        rateHeaders,
      );
    }
  };
}
