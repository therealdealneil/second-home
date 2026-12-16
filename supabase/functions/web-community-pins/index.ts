import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createWebCommunityPinsHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis } = loadEdgeRuntimeEnv();
    const trustedProxySecret = Deno.env.get("WEB_PROXY_RATE_LIMIT_SECRET")?.trim();
    return createWebCommunityPinsHandler({ db, redis, trustedProxySecret })(req);
  }),
);
