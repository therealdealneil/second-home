import { errorResponse } from "./http.ts";
import type { SlidingWindowResult, UpstashRedisClient } from "./redis.ts";

export function buildRateLimitHeaders(
  limit: number,
  result: Pick<SlidingWindowResult, "remaining" | "resetAtMs">,
): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(Math.max(0, result.remaining)),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1000)),
  };
}

export function rateLimitExceededResponse(
  limit: number,
  result: Pick<SlidingWindowResult, "remaining" | "resetAtMs">,
  nowMs: number,
  message: string,
): Response {
  const retryAfterSeconds = Math.max(1, Math.ceil((result.resetAtMs - nowMs) / 1000));
  return errorResponse(
    429,
    "rate_limit_exceeded",
    message,
    { retryAfterSeconds },
    {
      "Retry-After": String(retryAfterSeconds),
      ...buildRateLimitHeaders(limit, result),
    },
  );
}

function isValidIpv4(candidate: string): boolean {
  const parts = candidate.split(".");
  if (parts.length !== 4) {
    return false;
  }
  return parts.every((part) => {
    if (!/^[0-9]{1,3}$/.test(part)) {
      return false;
    }
    const n = Number.parseInt(part, 10);
    return n >= 0 && n <= 255;
  });
}

function normalizeCandidateIp(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) {
    return null;
  }

  // Handle bracketed IPv6 with optional port: [::1]:1234 -> ::1
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx === -1) {
      return null;
    }
    candidate = candidate.slice(1, closeIdx);
  } else if (/^[0-9]{1,3}(\.[0-9]{1,3}){3}:[0-9]{1,5}$/.test(candidate)) {
    // Handle IPv4 with port: 203.0.113.5:443 -> 203.0.113.5
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }

  candidate = candidate.toLowerCase();

  // Normalize IPv4-mapped IPv6 (e.g. ::ffff:203.0.113.42) to IPv4 so dual-stack
  // proxies share the same rate-limit bucket as plain IPv4 requests.
  if (candidate.startsWith("::ffff:")) {
    const mappedIpv4 = candidate.slice("::ffff:".length);
    return isValidIpv4(mappedIpv4) ? mappedIpv4 : null;
  }

  const isIpv4 = isValidIpv4(candidate);
  const isIpv6 = candidate.includes(":") && /^[0-9a-f:]+$/i.test(candidate);

  if (!isIpv4 && !isIpv6) {
    return null;
  }
  return candidate;
}

/**
 * Extracts and normalizes the client IP from standard proxy headers.
 * Falls back to `"unknown"` so headerless requests share a bounded bucket.
 */
export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip");
  if (cfIp) {
    const normalized = normalizeCandidateIp(cfIp);
    if (normalized) {
      return normalized;
    }
  }

  const realIp = req.headers.get("x-real-ip");
  if (realIp) {
    const normalized = normalizeCandidateIp(realIp);
    if (normalized) {
      return normalized;
    }
  }

  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0];
    if (first) {
      const normalized = normalizeCandidateIp(first);
      if (normalized) {
        return normalized;
      }
    }
  }

  return "unknown";
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Extracts the visitor IP for `web-h3-density`. When a request arrives from the
 * trusted Next.js web server with a matching `x-secondhome-proxy-secret` header,
 * uses the normalized `x-secondhome-client-ip` header; otherwise falls back to
 * `extractClientIp(req)` so arbitrary callers cannot spoof IPs.
 */
export function extractTrustedWebClientIp(req: Request, trustedProxySecret?: string): string {
  const secret = trustedProxySecret?.trim();
  if (secret) {
    const providedSecret = req.headers.get("x-secondhome-proxy-secret")?.trim() ?? "";
    const forwardedVisitorIp = req.headers.get("x-secondhome-client-ip");
    if (providedSecret && forwardedVisitorIp && constantTimeEqual(providedSecret, secret)) {
      const normalized = normalizeCandidateIp(forwardedVisitorIp);
      if (normalized) {
        return normalized;
      }
    }
  }
  return extractClientIp(req);
}

export type DualRateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
  limit: number;
};

/**
 * Enforces two independent sliding-window buckets (e.g. phone + device) in a single
 * atomic Redis Lua operation so a denial or error on either bucket never leaves a
 * reservation behind in the other.
 */
export async function enforceDualSlidingWindowLimit(params: {
  redis: Pick<UpstashRedisClient, "dualSlidingWindowLimit">;
  primaryKey: string;
  secondaryKey: string;
  primaryLimit: number;
  secondaryLimit: number;
  windowSeconds: number;
  nowMs: number;
}): Promise<DualRateLimitResult> {
  const { redis, primaryKey, secondaryKey, primaryLimit, secondaryLimit, windowSeconds, nowMs } =
    params;

  const result = await redis.dualSlidingWindowLimit(
    primaryKey,
    secondaryKey,
    primaryLimit,
    secondaryLimit,
    windowSeconds,
    nowMs,
  );

  if (!result.allowed) {
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: result.resetAtMs,
      limit: result.blockedBy === 2 ? secondaryLimit : primaryLimit,
    };
  }

  return {
    allowed: true,
    remaining: result.remaining,
    resetAtMs: result.resetAtMs,
    limit: Math.min(primaryLimit, secondaryLimit),
  };
}
