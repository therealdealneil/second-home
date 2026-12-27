import {
  SENTRY_WEB_DATA_COLLECTION,
  createScopedSentryScrubbers,
  scrubSentryLog,
} from "@second-home/shared";
import * as Sentry from "@sentry/nextjs";
import { describe, expect, it } from "vitest";

describe("Sentry web SDK envelope scrubbing", () => {
  it("redacts correlated query parameter secrets across event, breadcrumb, and span envelopes", async () => {
    const capturedEnvelopes: string[] = [];
    const { scrubBreadcrumb, scrubEvent, scrubSpan } = createScopedSentryScrubbers();

    Sentry.init({
      dsn: "https://public@example.ingest.sentry.io/1",
      environment: "test",
      dataCollection: SENTRY_WEB_DATA_COLLECTION,
      tracesSampleRate: 1.0,
      beforeSend: (event) => scrubEvent(event),
      beforeSendTransaction: (event) => scrubEvent(event),
      beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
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

    Sentry.addBreadcrumb({
      category: "navigation",
      data: {
        from: "/",
        to: "/?token=opaqueCredential&note=opaqueCredential",
      },
    });

    Sentry.captureEvent({
      message: "Client error on page",
      request: {
        url: "https://example.test/?token=opaqueCredential&note=opaqueCredential",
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
  });
});
