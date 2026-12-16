import { z } from "zod";
import { constantTimeEqualStrings } from "../_shared/attestation.ts";
import { errorResponse, extractBearerToken, jsonResponse, parseJsonBody } from "../_shared/http.ts";

const DispatchMatchAlertsSchema = z.object({
  householdId: z.string().uuid(),
});

export type DispatchMatchAlertsDeps = {
  expectedServiceRoleKey: string;
  dispatch: (householdId: string) => Promise<void>;
  scheduleBackgroundTask?: (task: Promise<unknown>) => void;
};

export function createDispatchMatchAlertsHandler(deps: DispatchMatchAlertsDeps) {
  return async function handleDispatchMatchAlerts(req: Request): Promise<Response> {
    if (req.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Method not allowed.");
    }

    const token = extractBearerToken(req);
    if (!token || !constantTimeEqualStrings(token, deps.expectedServiceRoleKey)) {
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

    const task = Promise.resolve(deps.dispatch(parsed.data.householdId)).catch(() => undefined);
    if (deps.scheduleBackgroundTask) {
      deps.scheduleBackgroundTask(task);
    }

    return jsonResponse({ ok: true, scheduled: true }, 202);
  };
}
