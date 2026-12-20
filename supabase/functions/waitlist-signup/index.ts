import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { createWaitlistSignupHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis } = loadEdgeRuntimeEnv();
    const trustedProxySecret = Deno.env.get("WEB_PROXY_RATE_LIMIT_SECRET")?.trim();
    return createWaitlistSignupHandler({ db, redis, trustedProxySecret })(req);
  }),
);
