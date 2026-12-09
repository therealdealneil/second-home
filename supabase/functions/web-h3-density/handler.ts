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
  WebH3DensityQuerySchema,
} from "../_shared/validation.ts";

export type WebH3DensityDeps = {
  db: Pick<EdgeDbAdapter, "getWebH3Density"> & Partial<Pick<EdgeDbAdapter, "getWebH3CellTotals">>;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit">;
  trustedProxySecret?: string;
  nowMs?: () => number;
};

export function createWebH3DensityHandler(deps: WebH3DensityDeps) {
  return async function handleWebH3Density(req: Request): Promise<Response> {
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
        `rl:map_query:ip:${ipHash}`,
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
        "Too many map requests. Please wait a moment and try again.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(MAP_QUERY_WEB_ANON_RATE_LIMIT, rateResult);

    const url = new URL(req.url);
    const rawDistrict = url.searchParams.get("district");
    const parsedQuery = WebH3DensityQuerySchema.safeParse(
      rawDistrict === null ? {} : { district: rawDistrict },
    );
    if (!parsedQuery.success) {
      const firstIssue = parsedQuery.error.issues[0]?.message ?? "Invalid query parameters.";
      return errorResponse(400, "invalid_request", firstIssue, {}, rateHeaders);
    }

    try {
      const district = parsedQuery.data.district;
      const [rows, rawCellTotals] = await Promise.all([
        deps.db.getWebH3Density({ district }),
        !district && typeof deps.db.getWebH3CellTotals === "function"
          ? deps.db.getWebH3CellTotals()
          : Promise.resolve(undefined),
      ]);
      // Defensive k-anonymity enforcement (>= 2 households per hex cell)
      const cells = rows.filter((row) => Number(row.household_count) >= 2);
      const cell_totals = rawCellTotals
        ? rawCellTotals.filter((row) => Number(row.household_count) >= 2)
        : undefined;
      return jsonResponse(
        {
          cells,
          count: cells.length,
          ...(cell_totals ? { cell_totals } : {}),
        },
        200,
        rateHeaders,
      );
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to load density map right now.",
        {},
        rateHeaders,
      );
    }
  };
}
