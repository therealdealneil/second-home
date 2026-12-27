import {
  SENTRY_WEB_DATA_COLLECTION,
  createScopedSentryScrubbers,
  scrubSentryLog,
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

export function seedRequestCorrelationUrl(url: string): void {
  getRequestScrubbers().seedUrl(url);
}

function seedFromServerHint(hint?: Sentry.BreadcrumbHint): void {
  if (!hint || typeof hint !== "object") {
    return;
  }
  const scrubbers = getRequestScrubbers();
  const input = (hint as { input?: unknown }).input;
  if (typeof input === "string") {
    scrubbers.seedUrl(input);
  } else if (
    input &&
    typeof input === "object" &&
    typeof (input as { url?: unknown }).url === "string"
  ) {
    scrubbers.seedUrl((input as { url: string }).url);
  }
  const reqUrl = (hint as { request?: { url?: unknown } }).request?.url;
  if (typeof reqUrl === "string") {
    scrubbers.seedUrl(reqUrl);
  }
  const responseUrl = (hint as { response?: { url?: unknown } }).response?.url;
  if (typeof responseUrl === "string") {
    scrubbers.seedUrl(responseUrl);
  }
}

Sentry.init({
  dsn: process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim(),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: SENTRY_WEB_DATA_COLLECTION,
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  beforeSend: (event) => getRequestScrubbers().scrubEvent(event),
  beforeSendTransaction: (event) => getRequestScrubbers().scrubEvent(event),
  beforeBreadcrumb: (breadcrumb, hint) => {
    seedFromServerHint(hint);
    return getRequestScrubbers().scrubBreadcrumb(breadcrumb);
  },
  beforeSendSpan: (span) => getRequestScrubbers().scrubSpan(span),
  beforeSendLog: (log) => scrubSentryLog(log),
});
