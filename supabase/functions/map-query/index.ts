import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createMapQueryHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis } = loadEdgeRuntimeEnv({ needAnonKey: true });
    return createMapQueryHandler({ db, redis })(req);
  }),
);
