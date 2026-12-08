import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createBlurredPreviewHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis } = loadEdgeRuntimeEnv();
    return createBlurredPreviewHandler({ db, redis })(req);
  }),
);
