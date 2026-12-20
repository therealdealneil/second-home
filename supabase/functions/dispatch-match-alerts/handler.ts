import { z } from "zod";
import { constantTimeEqualStrings } from "../_shared/attestation.ts";
import { errorResponse, extractBearerToken, jsonResponse, parseJsonBody } from "../_shared/http.ts";

const DispatchSingleHouseholdSchema = z
  .object({
    householdId: z.string().uuid(),
    resetCursor: z.boolean().optional(),
  })
  .strict();

const DispatchSweepSchema = z
  .object({
    mode: z.literal("sweep").optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();

const DispatchMatchAlertsSchema = z.union([DispatchSingleHouseholdSchema, DispatchSweepSchema]);

export type DispatchMatchAlertsDeps = {
  expectedServiceRoleKey?: string;
  expectedSecretKeys?: readonly string[];
  dispatch: (householdId: string, options?: { resetCursor?: boolean }) => Promise<void>;
  sweep?: (limit?: number) => Promise<unknown>;
  scheduleBackgroundTask?: (task: Promise<unknown>) => void;
};

function isAuthorizedServiceRequest(req: Request, deps: DispatchMatchAlertsDeps): boolean {
  const expectedKeys = [deps.expectedServiceRoleKey, ...(deps.expectedSecretKeys ?? [])].filter(
    (key): key is string => typeof key === "string" && key.trim().length > 0,
  );

  if (expectedKeys.length === 0) {
    return false;
  }

  const bearerToken = extractBearerToken(req);
  const apiKeyHeader = req.headers.get("apikey")?.trim() || null;
  const candidateTokens = [bearerToken, apiKeyHeader].filter(
    (tok): tok is string => typeof tok === "string" && tok.length > 0,
  );

  return candidateTokens.some((tok) =>
    expectedKeys.some((expected) => constantTimeEqualStrings(tok, expected)),
  );
}

export function createDispatchMatchAlertsHandler(deps: DispatchMatchAlertsDeps) {
  return async function handleDispatchMatchAlerts(req: Request): Promise<Response> {
    if (req.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Method not allowed.");
    }

    if (!isAuthorizedServiceRequest(req, deps)) {
      return errorResponse(401, "unauthorized", "Service authorization required.");
    }

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = DispatchMatchAlertsSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse(400, "invalid_request", "Invalid match alert dispatch payload.");
    }

    if ("householdId" in parsed.data) {
      const task = Promise.resolve(
        deps.dispatch(parsed.data.householdId, { resetCursor: parsed.data.resetCursor }),
      ).catch(() => undefined);
      if (deps.scheduleBackgroundTask) {
        deps.scheduleBackgroundTask(task);
      }

      return jsonResponse({ ok: true, scheduled: true, mode: "household" }, 202);
    }

    if (!deps.sweep) {
      return errorResponse(501, "not_implemented", "Match alert sweeper is not configured.");
    }

    const sweepTask = Promise.resolve(deps.sweep(parsed.data.limit)).catch(() => undefined);
    if (deps.scheduleBackgroundTask) {
      deps.scheduleBackgroundTask(sweepTask);
    }

    return jsonResponse({ ok: true, scheduled: true, mode: "sweep" }, 202);
  };
}
