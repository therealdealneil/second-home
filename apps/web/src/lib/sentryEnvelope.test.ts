import {
  SENTRY_WEB_DATA_COLLECTION,
  createScopedSentryScrubbers,
  scrubSentryLog,
} from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import {
  extractHintUrls,
  extractUrlCandidate,
  seedOrSanitizeResourceSpan,
} from "./sentryClientScrubbing";

describe("Sentry web SDK envelope scrubbing", () => {
  it("redacts correlated query parameter secrets from fetch argument arrays when fetch rejects without a response", async () => {
    const capturedEnvelopes: string[] = [];
    const { seedUrl, scrubBreadcrumb, scrubEvent, scrubSpan } = createScopedSentryScrubbers();

    Sentry.init({
      dsn: "https://public@example.ingest.sentry.io/1",
      environment: "test",
      dataCollection: SENTRY_WEB_DATA_COLLECTION,
      traceLifecycle: "static",
      tracesSampleRate: 1.0,
      beforeSend: (event) => scrubEvent(event),
      beforeSendTransaction: (event) => scrubEvent(event),
      beforeBreadcrumb: (breadcrumb, hint) => {
        const inputUrl = extractUrlCandidate((hint as { input?: unknown } | undefined)?.input);
        if (inputUrl) {
          seedUrl(inputUrl);
        }
        return scrubBreadcrumb(breadcrumb);
      },
      beforeSendSpan: Sentry.withStaticSpan((span) => scrubSpan(span)),
      beforeSendLog: (log) => scrubSentryLog(log),
      transport: () => ({
        send: async (envelope: unknown) => {
          capturedEnvelopes.push(JSON.stringify(envelope));
          return { statusCode: 200 };
        },
        flush: async () => true,
      }),
    });

    // Simulate SDK fetch breadcrumb when fetch rejects (no response.url) with hint.input as [url, init]
    Sentry.addBreadcrumb(
      {
        category: "fetch",
        data: {
          url: "https://example.test/?token=[Filtered]&note=opaqueCredential",
        },
      },
      {
        input: [
          "https://example.test/?token=opaqueCredential&note=opaqueCredential",
          { method: "GET" },
        ],
      },
    );

    Sentry.captureEvent({
      message: "Fetch rejected",
      request: {
        url: "https://example.test/?token=[Filtered]&note=opaqueCredential",
      },
      extra: {
        leakedCopy: "opaqueCredential",
      },
    });

    await Sentry.flush(2000);

    expect(capturedEnvelopes.length).toBeGreaterThan(0);
    const serialized = capturedEnvelopes.join("\n");
    expect(serialized).not.toContain("opaqueCredential");
    expect(serialized).toContain("[REDACTED]");

    // Also verify resource span (attributes["sentry.op"]: "resource.img") via production helper
    const resourceSpan = {
      span_id: "1234567890abcdef",
      trace_id: "1234567890abcdef1234567890abcdef",
      description: "https://example.test/avatar.png?token=[Filtered]&note=opaqueResourceCred",
      attributes: {
        "sentry.op": "resource.img",
        "url.full": "https://example.test/avatar.png?token=[Filtered]&note=opaqueResourceCred",
      },
    };
    const resourceUrls = seedOrSanitizeResourceSpan(resourceSpan);
    const scrubbedResourceSpan = scrubSpan(resourceSpan, undefined, resourceUrls);
    expect(JSON.stringify(scrubbedResourceSpan)).not.toContain("opaqueResourceCred");

    // Also verify filtered referrer when current URL is clean
    seedUrl("https://referrer.example.test/?token=opaqueReferrerCred&note=opaqueReferrerCred");
    const beforeCount = capturedEnvelopes.length;
    Sentry.captureEvent({
      message: "Error after navigation from credential referrer",
      request: {
        url: "https://example.test/safe",
        headers: {
          Referer: "https://referrer.example.test/?token=[Filtered]&note=opaqueReferrerCred",
        },
      },
    });
    await Sentry.flush(2000);
    expect(capturedEnvelopes.length).toBeGreaterThan(beforeCount);
    const referrerSerialized = capturedEnvelopes.slice(beforeCount).join("\n");
    expect(referrerSerialized).not.toContain("opaqueReferrerCred");
    expect(referrerSerialized).toContain("%5BREDACTED%5D");

    // Verify beforeOutgoingRequestSpan seeds correlation secrets before an early-ending request span flushes
    Sentry.getClient()?.on("beforeOutgoingRequestSpan", (_span, hint) => {
      for (const hintUrl of extractHintUrls(hint)) {
        seedUrl(hintUrl);
      }
    });
    const beforeSpanCount = capturedEnvelopes.length;
    Sentry.startSpan({ name: "GET /api/pending", op: "http.client" }, (span) => {
      Sentry.getClient()?.emit("beforeOutgoingRequestSpan", span, {
        input: [
          "https://example.test/pending?token=opaquePendingCred&note=opaquePendingCred",
          { method: "GET" },
        ],
        startTimestamp: Date.now(),
      });
      span.setAttribute(
        "url.full",
        "https://example.test/pending?token=[Filtered]&note=opaquePendingCred",
      );
      span.end();
    });
    await Sentry.flush(2000);
    expect(capturedEnvelopes.length).toBeGreaterThan(beforeSpanCount);
    const pendingSpanSerialized = capturedEnvelopes.slice(beforeSpanCount).join("\n");
    expect(pendingSpanSerialized).not.toContain("opaquePendingCred");
  });
});
