import {
  SENTRY_WEB_DATA_COLLECTION,
  createScopedSentryScrubbers,
  scrubSentryLog,
} from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";

const { seedUrl, scrubBreadcrumb, scrubEvent, scrubSpan } = createScopedSentryScrubbers();

function seedFromHint(hint?: Sentry.BreadcrumbHint): void {
  if (typeof window !== "undefined" && typeof window.location?.href === "string") {
    seedUrl(window.location.href);
  }
  if (!hint || typeof hint !== "object") {
    return;
  }
  const input = (hint as { input?: unknown }).input;
  if (typeof input === "string") {
    seedUrl(input);
  } else if (
    input &&
    typeof input === "object" &&
    typeof (input as { url?: unknown }).url === "string"
  ) {
    seedUrl((input as { url: string }).url);
  }
  const responseUrl = (hint as { response?: { url?: unknown } }).response?.url;
  if (typeof responseUrl === "string") {
    seedUrl(responseUrl);
  }
  const xhrUrl = (hint as { xhr?: { __sentry_xhr_v3__?: { url?: unknown } } }).xhr
    ?.__sentry_xhr_v3__?.url;
  if (typeof xhrUrl === "string") {
    seedUrl(xhrUrl);
  }
}

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: SENTRY_WEB_DATA_COLLECTION,
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  beforeSend: (event) => {
    seedFromHint();
    return scrubEvent(event);
  },
  beforeSendTransaction: (event) => {
    seedFromHint();
    return scrubEvent(event);
  },
  beforeBreadcrumb: (breadcrumb, hint) => {
    seedFromHint(hint);
    return scrubBreadcrumb(breadcrumb);
  },
  beforeSendSpan: (span) => {
    seedFromHint();
    return scrubSpan(span);
  },
  beforeSendLog: (log) => scrubSentryLog(log),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
