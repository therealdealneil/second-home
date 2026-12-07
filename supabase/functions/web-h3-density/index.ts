import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createWebH3DensityHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis } = loadEdgeRuntimeEnv();
    return createWebH3DensityHandler({ db, redis })(req);
  }),
);
