import { withEdgeErrorBoundary } from "../_shared/env.ts";
import { errorResponse } from "../_shared/http.ts";
import {
  dispatchNewHouseholdMatchAlerts,
  scheduleEdgeBackgroundTask,
  sweepPendingMatchAlerts,
} from "../_shared/notifications.ts";
import { createDispatchMatchAlertsHandler } from "./handler.ts";

function parseSupabaseSecretKeys(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return [];
    }
    return Object.values(parsed as Record<string, unknown>).filter(
      (val): val is string => typeof val === "string" && val.trim().length > 0,
    );
  } catch {
    return [];
  }
}

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
    const secretKeys = parseSupabaseSecretKeys(Deno.env.get("SUPABASE_SECRET_KEYS"));
    if (!serviceRoleKey && secretKeys.length === 0) {
      return errorResponse(500, "server_configuration_error", "Server configuration error.");
    }

    return createDispatchMatchAlertsHandler({
      expectedServiceRoleKey: serviceRoleKey,
      expectedSecretKeys: secretKeys,
      dispatch: dispatchNewHouseholdMatchAlerts,
      sweep: sweepPendingMatchAlerts,
      scheduleBackgroundTask: scheduleEdgeBackgroundTask,
    })(req);
  }),
);
