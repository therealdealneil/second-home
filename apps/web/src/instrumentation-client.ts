import { SENTRY_WEB_DATA_COLLECTION, createScopedSentryScrubbers } from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";
import {
  extractHintUrls,
  getPathnameKey,
  seedOrSanitizeResourceSpan,
} from "./lib/sentryClientScrubbing";

const { seedUrl, scrubBreadcrumb, scrubEvent, scrubLog, scrubSpan } = createScopedSentryScrubbers();

if (typeof window !== "undefined" && typeof window.location?.href === "string") {
  seedUrl(window.location.href);
}
if (typeof document !== "undefined" && typeof document.referrer === "string" && document.referrer) {
  seedUrl(document.referrer);
}

const pendingSpanUrls = new Map<string, string[]>();

function bindPendingSpanUrls(spanId: string, urls: string[]): void {
  if (urls.length === 0) {
    return;
  }
  const existing = pendingSpanUrls.get(spanId);
  if (!existing && pendingSpanUrls.size >= 10000) {
    const oldestKey = pendingSpanUrls.keys().next().value;
    if (oldestKey !== undefined) {
      pendingSpanUrls.delete(oldestKey);
    }
  }
  const merged = existing ? [...existing] : [];
  for (const url of urls) {
    if (!merged.includes(url)) {
      merged.push(url);
    }
  }
  pendingSpanUrls.set(spanId, merged);
}

function seedFromHint(hint?: Sentry.BreadcrumbHint): void {
  if (typeof window !== "undefined" && typeof window.location?.href === "string") {
    seedUrl(window.location.href);
  }
  if (
    typeof document !== "undefined" &&
    typeof document.referrer === "string" &&
    document.referrer
  ) {
    seedUrl(document.referrer);
  }
  for (const url of extractHintUrls(hint)) {
    seedUrl(url);
  }
}

let cachedResourceEntries: Array<{ name: string; startTime: number }> = [];
let cachedResourcePathIndex = new Map<string, string[]>();

function getResourceUrlsForPath(targetPath: string): string[] {
  if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") {
    return [];
  }
  const entries = performance.getEntriesByType("resource");
  const isCacheValid =
    entries.length === cachedResourceEntries.length &&
    entries.every(
      (entry, idx) =>
        entry.name === cachedResourceEntries[idx]?.name &&
        entry.startTime === cachedResourceEntries[idx]?.startTime,
    );
  if (!isCacheValid) {
    const nextIndex = new Map<string, string[]>();
    const nextCachedEntries: Array<{ name: string; startTime: number }> = [];
    for (const entry of entries) {
      if (typeof entry.name !== "string") {
        continue;
      }
      nextCachedEntries.push({ name: entry.name, startTime: entry.startTime });
      const path = getPathnameKey(entry.name);
      if (!path) {
        continue;
      }
      const bucket = nextIndex.get(path);
      if (bucket) {
        bucket.push(entry.name);
      } else {
        nextIndex.set(path, [entry.name]);
      }
    }
    cachedResourceEntries = nextCachedEntries;
    cachedResourcePathIndex = nextIndex;
  }
  return cachedResourcePathIndex.get(targetPath) ?? [];
}

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: SENTRY_WEB_DATA_COLLECTION,
  traceLifecycle: "static",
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
  beforeSendSpan: Sentry.withStaticSpan((span) => {
    seedFromHint();
    const spanId = (span as { span_id?: string }).span_id;
    const retainedSpanUrls = spanId ? pendingSpanUrls.get(spanId) : undefined;
    if (spanId) {
      pendingSpanUrls.delete(spanId);
    }
    const resourceUrls = seedOrSanitizeResourceSpan(span, getResourceUrlsForPath);
    const extraUrls =
      retainedSpanUrls && retainedSpanUrls.length > 0
        ? [...retainedSpanUrls, ...resourceUrls]
        : resourceUrls;
    return scrubSpan(span, undefined, extraUrls);
  }),
  beforeSendLog: (log) => {
    seedFromHint();
    return scrubLog(log);
  },
});

Sentry.getClient()?.on("beforeOutgoingRequestSpan", (span, hint) => {
  seedFromHint(hint);
  const spanId = span.spanContext().spanId;
  if (spanId && span.isRecording()) {
    bindPendingSpanUrls(spanId, extractHintUrls(hint));
  }
});

export const onRouterTransitionStart: typeof Sentry.captureRouterTransitionStart = (
  url,
  ...rest
) => {
  if (typeof url === "string") {
    seedUrl(url);
  }
  return Sentry.captureRouterTransitionStart(url, ...rest);
};
