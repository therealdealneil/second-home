import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentrySpan } from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  sendDefaultPii: false,
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  beforeSend: (event) => scrubSentryEvent(event),
  beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
  beforeSendSpan: (span) => scrubSentrySpan(span),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
