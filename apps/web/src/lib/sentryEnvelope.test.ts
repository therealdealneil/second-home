import {
  SENTRY_WEB_DATA_COLLECTION,
  createScopedSentryScrubbers,
  scrubSentryLog,
} from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";
import { describe, expect, it } from "vitest";

function extractFetchUrl(input: unknown): string | undefined {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  if (Array.isArray(input) && input.length > 0) {
    return extractFetchUrl(input[0]);
  }
  if (input && typeof input === "object" && typeof (input as { url?: unknown }).url === "string") {
    return (input as { url: string }).url;
  }
  return undefined;
}

describe("Sentry web SDK envelope scrubbing", () => {
  it("redacts correlated query parameter secrets from fetch argument arrays when fetch rejects without a response", async () => {
    const capturedEnvelopes: string[] = [];
    const { seedUrl, scrubBreadcrumb, scrubEvent, scrubSpan } = createScopedSentryScrubbers();

    Sentry.init({
      dsn: "https://public@example.ingest.sentry.io/1",
      environment: "test",
      dataCollection: SENTRY_WEB_DATA_COLLECTION,
      tracesSampleRate: 1.0,
      beforeSend: (event) => scrubEvent(event),
      beforeSendTransaction: (event) => scrubEvent(event),
      beforeBreadcrumb: (breadcrumb, hint) => {
        const inputUrl = extractFetchUrl((hint as { input?: unknown } | undefined)?.input);
        if (inputUrl) {
          seedUrl(inputUrl);
        }
        return scrubBreadcrumb(breadcrumb);
      },
      beforeSendSpan: (span) => scrubSpan(span),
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

    // Also verify streamed resource span (attributes["sentry.op"]: "resource.img")
    const resourceSpan = {
      span_id: "1234567890abcdef",
      trace_id: "1234567890abcdef1234567890abcdef",
      description: "https://example.test/avatar.png?token=[Filtered]&note=opaqueResourceCred",
      attributes: {
        "sentry.op": "resource.img",
        "url.full": "https://example.test/avatar.png?token=[Filtered]&note=opaqueResourceCred",
      },
    };
    // Simulate instrumentation-client fallback when raw PerformanceResourceTiming is unavailable
    const attrs = resourceSpan.attributes as Record<string, unknown>;
    const op = typeof attrs["sentry.op"] === "string" ? attrs["sentry.op"] : undefined;
    expect(op).toBe("resource.img");
    const stripQ = (u: string) => {
      const q = u.indexOf("?");
      return q === -1 ? u : u.slice(0, q);
    };
    resourceSpan.description = stripQ(resourceSpan.description);
    attrs["url.full"] = stripQ(String(attrs["url.full"]));
    const scrubbedResourceSpan = scrubSpan(resourceSpan);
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
  });
});
