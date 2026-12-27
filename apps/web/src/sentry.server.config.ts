import { SENTRY_WEB_DATA_COLLECTION, createScopedSentryScrubbers } from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";

type PendingSpanScrubber = {
  scrubbers: ReturnType<typeof createScopedSentryScrubbers>;
  extraUrls: string[];
};

const scopeScrubbers = new WeakMap<object, ReturnType<typeof createScopedSentryScrubbers>>();
const spanIdScrubbers = new Map<string, PendingSpanScrubber>();
const transactionScrubbers = new Map<string, ReturnType<typeof createScopedSentryScrubbers>>();

function bindTransactionScrubber(
  spanId: string,
  scrubbers: ReturnType<typeof createScopedSentryScrubbers>,
): void {
  if (!transactionScrubbers.has(spanId) && transactionScrubbers.size >= 10000) {
    const oldestKey = transactionScrubbers.keys().next().value;
    if (oldestKey !== undefined) {
      transactionScrubbers.delete(oldestKey);
    }
  }
  transactionScrubbers.set(spanId, scrubbers);
}

function getRequestScrubbers(): ReturnType<typeof createScopedSentryScrubbers> {
  const scope = Sentry.getIsolationScope();
  let scrubbers = scopeScrubbers.get(scope);
  if (!scrubbers) {
    scrubbers = createScopedSentryScrubbers(1000);
    scopeScrubbers.set(scope, scrubbers);
  }
  return scrubbers;
}

function bindSpanScrubbers(
  spanId: string,
  scrubbers: ReturnType<typeof createScopedSentryScrubbers>,
  rawUrl?: string,
): void {
  const existing = spanIdScrubbers.get(spanId);
  if (!existing && spanIdScrubbers.size >= 10000) {
    const oldestKey = spanIdScrubbers.keys().next().value;
    if (oldestKey !== undefined) {
      spanIdScrubbers.delete(oldestKey);
    }
  }
  const extraUrls = existing ? [...existing.extraUrls] : [];
  if (rawUrl && !extraUrls.includes(rawUrl)) {
    extraUrls.push(rawUrl);
  }
  spanIdScrubbers.set(spanId, { scrubbers, extraUrls });
}

export function seedRequestCorrelationUrl(url: string): void {
  getRequestScrubbers().seedUrl(url);
}

function extractServerUrlCandidate(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (typeof URL !== "undefined" && value instanceof URL) {
    return value.href;
  }
  if (Array.isArray(value) && value.length > 0) {
    return extractServerUrlCandidate(value[0]);
  }
  if (value && typeof value === "object") {
    const obj = value as {
      url?: unknown;
      origin?: unknown;
      protocol?: unknown;
      host?: unknown;
      path?: unknown;
    };
    if (typeof obj.url === "string") {
      return obj.url;
    }
    if (typeof obj.origin === "string" && typeof obj.path === "string") {
      return `${obj.origin}${obj.path}`;
    }
    if (
      typeof obj.protocol === "string" &&
      typeof obj.host === "string" &&
      typeof obj.path === "string"
    ) {
      return `${obj.protocol}//${obj.host}${obj.path}`;
    }
    if (typeof obj.path === "string") {
      return obj.path;
    }
  }
  return undefined;
}

function seedFromServerHint(hint?: Sentry.BreadcrumbHint): void {
  if (!hint || typeof hint !== "object") {
    return;
  }
  const scrubbers = getRequestScrubbers();
  const inputUrl = extractServerUrlCandidate((hint as { input?: unknown }).input);
  if (inputUrl) {
    scrubbers.seedUrl(inputUrl);
  }
  const reqUrl = extractServerUrlCandidate((hint as { request?: unknown }).request);
  if (reqUrl) {
    scrubbers.seedUrl(reqUrl);
  }
  const responseUrl = (hint as { response?: { url?: unknown } }).response?.url;
  if (typeof responseUrl === "string") {
    scrubbers.seedUrl(responseUrl);
  }
}

function bindOutgoingRequestSpan(span: Sentry.Span, request: unknown): void {
  const scrubbers = getRequestScrubbers();
  const rawUrl = extractServerUrlCandidate(request);
  if (rawUrl) {
    scrubbers.seedUrl(rawUrl);
  }
  const spanId = span.spanContext().spanId;
  if (spanId && span.isRecording()) {
    bindSpanScrubbers(spanId, scrubbers, rawUrl);
  }
}

Sentry.init({
  dsn: process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim(),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: SENTRY_WEB_DATA_COLLECTION,
  traceLifecycle: "static",
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  integrations: (defaults) => [
    ...defaults.filter(
      (integration) => integration.name !== "NodeFetch" && integration.name !== "Http",
    ),
    Sentry.nativeNodeFetchIntegration({
      requestHook: bindOutgoingRequestSpan,
    }),
    Sentry.httpIntegration({
      disableIncomingRequestSpans: true,
      outgoingRequestHook: bindOutgoingRequestSpan,
    }),
  ],
  beforeSend: (event) => getRequestScrubbers().scrubEvent(event),
  beforeSendTransaction: (event) => {
    const traceSpanId = (event.contexts?.trace as { span_id?: unknown } | undefined)?.span_id;
    const bound =
      typeof traceSpanId === "string" ? transactionScrubbers.get(traceSpanId) : undefined;
    if (typeof traceSpanId === "string") {
      transactionScrubbers.delete(traceSpanId);
    }
    const scrubbers = bound ?? getRequestScrubbers();
    return scrubbers.scrubEvent(event);
  },
  beforeBreadcrumb: (breadcrumb, hint) => {
    seedFromServerHint(hint);
    return getRequestScrubbers().scrubBreadcrumb(breadcrumb);
  },
  beforeSendSpan: Sentry.withStaticSpan((span) => {
    const spanId = (span as { span_id?: string }).span_id;
    const pending = spanId ? spanIdScrubbers.get(spanId) : undefined;
    if (spanId) {
      spanIdScrubbers.delete(spanId);
    }
    const scrubbers = pending?.scrubbers ?? getRequestScrubbers();
    return scrubbers.scrubSpan(span, undefined, pending?.extraUrls);
  }),
  beforeSendLog: (log) => getRequestScrubbers().scrubLog(log),
});

Sentry.getClient()?.on("spanStart", (span) => {
  if (!span.isRecording()) {
    return;
  }
  const scrubbers = getRequestScrubbers();
  const spanJson = Sentry.spanToJSON(span) as {
    span_id?: string;
    parent_span_id?: string;
    data?: Record<string, unknown>;
    attributes?: Record<string, unknown>;
  };
  if (typeof spanJson.span_id === "string" && spanJson.span_id) {
    bindSpanScrubbers(spanJson.span_id, scrubbers);
    if (Sentry.getRootSpan(span) === span) {
      bindTransactionScrubber(spanJson.span_id, scrubbers);
    }
  }
  const data = spanJson.data ?? spanJson.attributes;
  let firstSeededUrl: string | undefined;
  if (data) {
    for (const key of ["url.full", "http.url", "http.target", "url.query"] as const) {
      const val = data[key];
      if (typeof val === "string") {
        scrubbers.seedUrl(val);
        firstSeededUrl ??= val;
      }
    }
  }
  const spanId = span.spanContext().spanId;
  if (spanId && span.isRecording()) {
    bindSpanScrubbers(spanId, scrubbers, firstSeededUrl);
  }
});
