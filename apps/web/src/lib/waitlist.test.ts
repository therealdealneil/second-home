import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/waitlist/route";
import { extractVisitorIp } from "./requestIp";
import { submitWebWaitlistSignup } from "./waitlist";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("submitWebWaitlistSignup", () => {
  it("returns 400 on invalid input without calling upstream", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const result = await submitWebWaitlistSignup(
      {
        metro: "Other",
        contact: "not-valid",
      },
      {
        supabaseUrl: "https://example.supabase.co",
        supabasePublishableKey: "anon-key",
        fetchImpl: fetchMock,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
      expect(result.error).toBe("invalid_request");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 503 when Supabase env vars are not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");

    const result = await submitWebWaitlistSignup({
      metro: "Austin, TX",
      contact: "user@example.com",
    });

    expect(result).toEqual({
      ok: false,
      status: 503,
      error: "service_unavailable",
      message: "Waitlist signup is unavailable in preview mode.",
    });
  });

  it("forwards source='web', proxy secret, and client IP to waitlist-signup edge function", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = "";

    const fetchMock: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      capturedBody = String(init?.body ?? "");
      return new Response(JSON.stringify({ ok: true, resolvedCity: "Sugar Land, TX" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const result = await submitWebWaitlistSignup(
      {
        metro: "Other",
        customCity: "Sugar Land, TX",
        contact: "+1 (281) 555-0199",
      },
      {
        supabaseUrl: "https://example.supabase.co/",
        supabasePublishableKey: "anon-key",
        proxySecret: "proxy-secret-123",
        clientIp: "203.0.113.42",
        fetchImpl: fetchMock,
      },
    );

    expect(result).toEqual({
      ok: true,
      status: 200,
      resolvedCity: "Sugar Land, TX",
    });
    expect(capturedUrl).toBe("https://example.supabase.co/functions/v1/waitlist-signup");
    expect(capturedHeaders["x-secondhome-proxy-secret"]).toBe("proxy-secret-123");
    expect(capturedHeaders["x-secondhome-client-ip"]).toBe("203.0.113.42");
    expect(capturedHeaders.apikey).toBe("anon-key");
    expect(capturedHeaders.Authorization).toBe("Bearer anon-key");
    expect(JSON.parse(capturedBody)).toEqual({
      metro: "Other",
      customCity: "Sugar Land, TX",
      contact: "+1 (281) 555-0199",
      source: "web",
    });
  });

  it("maps upstream 429 with Retry-After, 400, 500, invalid schema, and network errors cleanly", async () => {
    const rateLimited = await submitWebWaitlistSignup(
      { metro: "Houston, TX", contact: "a@example.com" },
      {
        supabaseUrl: "https://example.supabase.co",
        supabasePublishableKey: "anon-key",
        fetchImpl: async () =>
          new Response(JSON.stringify({ message: "Slow down" }), {
            status: 429,
            headers: { "Retry-After": "1200" },
          }),
      },
    );
    expect(rateLimited).toEqual({
      ok: false,
      status: 429,
      error: "rate_limited",
      message: "Slow down",
      retryAfterSeconds: 1200,
    });

    const badRequest = await submitWebWaitlistSignup(
      { metro: "Houston, TX", contact: "a@example.com" },
      {
        supabaseUrl: "https://example.supabase.co",
        supabasePublishableKey: "anon-key",
        fetchImpl: async () =>
          new Response(JSON.stringify({ message: "Bad contact" }), { status: 400 }),
      },
    );
    expect(badRequest).toEqual({
      ok: false,
      status: 400,
      error: "invalid_request",
      message: "Bad contact",
    });

    const upstreamDown = await submitWebWaitlistSignup(
      { metro: "Houston, TX", contact: "a@example.com" },
      {
        supabaseUrl: "https://example.supabase.co",
        supabasePublishableKey: "anon-key",
        fetchImpl: async () => new Response("Internal error", { status: 500 }),
      },
    );
    expect(upstreamDown.ok).toBe(false);
    if (!upstreamDown.ok) {
      expect(upstreamDown.status).toBe(503);
    }

    const malformedSuccess = await submitWebWaitlistSignup(
      { metro: "Houston, TX", contact: "a@example.com" },
      {
        supabaseUrl: "https://example.supabase.co",
        supabasePublishableKey: "anon-key",
        fetchImpl: async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      },
    );
    expect(malformedSuccess.ok).toBe(false);
    if (!malformedSuccess.ok) {
      expect(malformedSuccess.status).toBe(503);
    }

    const networkError = await submitWebWaitlistSignup(
      { metro: "Houston, TX", contact: "a@example.com" },
      {
        supabaseUrl: "https://example.supabase.co",
        supabasePublishableKey: "anon-key",
        fetchImpl: async () => {
          throw new Error("ECONNRESET");
        },
      },
    );
    expect(networkError.ok).toBe(false);
    if (!networkError.ok) {
      expect(networkError.status).toBe(503);
    }
  });
});

describe("POST /api/waitlist", () => {
  it("rejects malformed JSON and non-object bodies with 400 and Cache-Control: no-store", async () => {
    const badJsonRes = await POST(
      new Request("https://getsecondhome.com/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
    );
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers.get("Cache-Control")).toBe("no-store");

    const arrayBodyRes = await POST(
      new Request("https://getsecondhome.com/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(["Austin, TX"]),
      }),
    );
    expect(arrayBodyRes.status).toBe(400);
    expect(arrayBodyRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects invalid waitlist payloads with 400", async () => {
    const res = await POST(
      new Request("https://getsecondhome.com/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ metro: "Austin, TX", contact: "bad" }),
      }),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 200 on valid submission and forwards 429 Retry-After with Cache-Control: no-store", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubEnv("WEB_PROXY_RATE_LIMIT_SECRET", "proxy-secret");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, resolvedCity: "Dallas-Fort Worth, TX" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const okRes = await POST(
      new Request("https://getsecondhome.com/api/waitlist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "198.51.100.77",
        },
        body: JSON.stringify({
          metro: "Dallas-Fort Worth, TX",
          contact: "family@example.com",
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await okRes.json()).toEqual({ ok: true, resolvedCity: "Dallas-Fort Worth, TX" });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Too many waitlist submissions." }), {
        status: 429,
        headers: { "Retry-After": "900" },
      }),
    );

    const limitedRes = await POST(
      new Request("https://getsecondhome.com/api/waitlist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "198.51.100.77",
        },
        body: JSON.stringify({
          metro: "Austin, TX",
          contact: "family@example.com",
        }),
      }),
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBe("900");
    expect(limitedRes.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("extractVisitorIp", () => {
  it("prefers Vercel-managed x-vercel-forwarded-for, then x-real-ip, then x-forwarded-for, and ignores cf-connecting-ip", () => {
    const req1 = new Request("https://getsecondhome.com/api/waitlist", {
      headers: {
        "cf-connecting-ip": "192.0.2.99",
        "x-forwarded-for": "198.51.100.1, 10.0.0.1",
        "x-real-ip": "198.51.100.2",
        "x-vercel-forwarded-for": "203.0.113.50, 10.0.0.2",
      },
    });
    expect(extractVisitorIp(req1)).toBe("203.0.113.50");

    const req2 = new Request("https://getsecondhome.com/api/waitlist", {
      headers: {
        "cf-connecting-ip": "192.0.2.99",
        "x-real-ip": "198.51.100.2",
      },
    });
    expect(extractVisitorIp(req2)).toBe("198.51.100.2");

    const req3 = new Request("https://getsecondhome.com/api/waitlist", {
      headers: {
        "cf-connecting-ip": "192.0.2.99",
      },
    });
    expect(extractVisitorIp(req3)).toBeUndefined();
  });
});
