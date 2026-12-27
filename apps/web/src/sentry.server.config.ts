import {
  SENTRY_WEB_DATA_COLLECTION,
  createScopedSentryScrubbers,
  scrubSentryLog,
  scrubSentrySpan,
} from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";

const scopeScrubbers = new WeakMap<object, ReturnType<typeof createScopedSentryScrubbers>>();

function getRequestScrubbers(): ReturnType<typeof createScopedSentryScrubbers> {
  const scope = Sentry.getIsolationScope();
  let scrubbers = scopeScrubbers.get(scope);
  if (!scrubbers) {
    scrubbers = createScopedSentryScrubbers(1000);
    scopeScrubbers.set(scope, scrubbers);
  }
  return scrubbers;
}

Sentry.init({
  dsn: process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim(),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: SENTRY_WEB_DATA_COLLECTION,
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  beforeSend: (event) => getRequestScrubbers().scrubEvent(event),
  beforeSendTransaction: (event) => getRequestScrubbers().scrubEvent(event),
  beforeBreadcrumb: (breadcrumb) => getRequestScrubbers().scrubBreadcrumb(breadcrumb),
  beforeSendSpan: (span) => scrubSentrySpan(span),
  beforeSendLog: (log) => scrubSentryLog(log),
});
