import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createWebH3DensityHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis } = loadEdgeRuntimeEnv();
    const trustedProxySecret = Deno.env.get("WEB_PROXY_RATE_LIMIT_SECRET")?.trim();
    return createWebH3DensityHandler({ db, redis, trustedProxySecret })(req);
  }),
);
