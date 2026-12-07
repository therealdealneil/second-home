import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createSendSmsOtpHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis, attestation } = loadEdgeRuntimeEnv({
      needAttestation: true,
      needAnonKey: true,
    });
    return createSendSmsOtpHandler({ db, redis, attestation })(req);
  }),
);
