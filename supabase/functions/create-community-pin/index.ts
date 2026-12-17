import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { handleCorsPreflight } from "../_shared/http.ts";
import { createCreateCommunityPinHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const preflight = handleCorsPreflight(req);
    if (preflight) {
      return preflight;
    }
    const { db, redis, attestation } = loadEdgeRuntimeEnv({ needAttestation: true });
    return createCreateCommunityPinHandler({ db, redis, attestation })(req);
  }),
);
