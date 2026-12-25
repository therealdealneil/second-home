import { latLngToCell } from "h3-js";
import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createUpdateHouseholdLocationHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis, attestation } = loadEdgeRuntimeEnv({ needAttestation: true });
    return createUpdateHouseholdLocationHandler({
      db,
      redis,
      attestation,
      latLngToH3Res7: (lat, lng) => latLngToCell(lat, lng, 7),
    })(req);
  }),
);
