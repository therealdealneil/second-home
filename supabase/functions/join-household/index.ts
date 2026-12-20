import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import {
  dispatchNewHouseholdMatchAlerts,
  scheduleEdgeBackgroundTask,
} from "../_shared/notifications.ts";
import { createJoinHouseholdHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis, attestation } = loadEdgeRuntimeEnv({ needAttestation: true });
    return createJoinHouseholdHandler({
      db,
      redis,
      attestation,
      onHouseholdJoined: (householdId) =>
        dispatchNewHouseholdMatchAlerts(householdId, { resetCursor: true }),
      scheduleBackgroundTask: scheduleEdgeBackgroundTask,
    })(req);
  }),
);
