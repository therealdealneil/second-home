import { withEdgeErrorBoundary } from "../_shared/env.ts";
import { errorResponse } from "../_shared/http.ts";
import {
  dispatchNewHouseholdMatchAlerts,
  scheduleEdgeBackgroundTask,
  sweepPendingMatchAlerts,
} from "../_shared/notifications.ts";
import { createDispatchMatchAlertsHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceRoleKey) {
      return errorResponse(500, "server_configuration_error", "Server configuration error.");
    }

    return createDispatchMatchAlertsHandler({
      expectedServiceRoleKey: serviceRoleKey,
      dispatch: dispatchNewHouseholdMatchAlerts,
      sweep: sweepPendingMatchAlerts,
      scheduleBackgroundTask: scheduleEdgeBackgroundTask,
    })(req);
  }),
);
