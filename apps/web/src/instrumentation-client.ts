import { SENTRY_WEB_DATA_COLLECTION, createScopedSentryScrubbers } from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";

const { seedUrl, scrubBreadcrumb, scrubEvent, scrubLog, scrubSpan } = createScopedSentryScrubbers();

if (typeof window !== "undefined" && typeof window.location?.href === "string") {
  seedUrl(window.location.href);
}
if (typeof document !== "undefined" && typeof document.referrer === "string" && document.referrer) {
  seedUrl(document.referrer);
}

function extractUrlCandidate(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (typeof URL !== "undefined" && value instanceof URL) {
    return value.href;
  }
  if (Array.isArray(value) && value.length > 0) {
    return extractUrlCandidate(value[0]);
  }
  if (value && typeof value === "object" && typeof (value as { url?: unknown }).url === "string") {
    return (value as { url: string }).url;
  }
  return undefined;
}

const pendingSpanUrls = new Map<string, string[]>();

function extractHintUrls(hint?: Sentry.BreadcrumbHint): string[] {
  if (!hint || typeof hint !== "object") {
    return [];
  }
  const urls: string[] = [];
  const addUrl = (candidate: string | undefined): void => {
    if (candidate && !urls.includes(candidate)) {
      urls.push(candidate);
    }
  };
  addUrl(extractUrlCandidate((hint as { input?: unknown }).input));
  const responseUrl = (hint as { response?: { url?: unknown } }).response?.url;
  if (typeof responseUrl === "string") {
    addUrl(responseUrl);
  }
  const xhrUrl = (hint as { xhr?: { __sentry_xhr_v3__?: { url?: unknown } } }).xhr
    ?.__sentry_xhr_v3__?.url;
  if (typeof xhrUrl === "string") {
    addUrl(xhrUrl);
  }
  return urls;
}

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

function stripUrlQueryAndHash(url: string): string {
  const qIdx = url.indexOf("?");
  const hIdx = url.indexOf("#");
  const cut = qIdx !== -1 && hIdx !== -1 ? Math.min(qIdx, hIdx) : qIdx !== -1 ? qIdx : hIdx;
  return cut === -1 ? url : url.slice(0, cut);
}

function getPathnameKey(url: string): string | undefined {
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "https://example.invalid";
    return new URL(url, base).pathname;
  } catch {
    return undefined;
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

function seedOrSanitizeResourceSpan(span: object): string[] {
  const data =
    (span as { data?: Record<string, unknown>; attributes?: Record<string, unknown> }).data ??
    (span as { attributes?: Record<string, unknown> }).attributes;
  const op =
    (typeof data?.["sentry.op"] === "string" ? data["sentry.op"] : undefined) ??
    (span as { op?: unknown }).op;
  if (typeof op !== "string" || !op.startsWith("resource.")) {
    return [];
  }
  const candidateUrl =
    (typeof data?.["url.full"] === "string" ? data["url.full"] : undefined) ??
    (typeof data?.["http.url"] === "string" ? data["http.url"] : undefined) ??
    (typeof (span as { description?: unknown }).description === "string"
      ? (span as { description: string }).description
      : undefined);
  const targetPath = candidateUrl ? getPathnameKey(candidateUrl) : undefined;
  const matchedUrls = targetPath ? getResourceUrlsForPath(targetPath) : [];
  if (matchedUrls.length === 0) {
    const desc = (span as { description?: unknown }).description;
    if (typeof desc === "string") {
      (span as { description: string }).description = stripUrlQueryAndHash(desc);
    }
    if (data) {
      for (const key of ["url.full", "http.url"] as const) {
        if (typeof data[key] === "string") {
          data[key] = stripUrlQueryAndHash(data[key]);
        }
      }
      if ("url.query" in data) {
        delete data["url.query"];
      }
    }
  }
  return matchedUrls;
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
    const spanId = (span as { span_id?: string }).span_id;
    const retainedSpanUrls = spanId ? pendingSpanUrls.get(spanId) : undefined;
    if (spanId) {
      pendingSpanUrls.delete(spanId);
    }
    const resourceUrls = seedOrSanitizeResourceSpan(span);
    const extraUrls =
      retainedSpanUrls && retainedSpanUrls.length > 0
        ? [...retainedSpanUrls, ...resourceUrls]
        : resourceUrls;
    return scrubSpan(span, undefined, extraUrls);
  },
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
