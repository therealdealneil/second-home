import { describe, expect, it } from "vitest";
import { MAX_CURRENT_RADIUS_METERS } from "./enums";
import {
  DEFAULT_APP_ORIGIN,
  DEFAULT_DISCOVERY_FILTERS,
  DISCOVERY_RADIUS_OPTIONS_MILES,
  DiscoveryFiltersSchema,
  HouseholdIdSchema,
  InviteCodeSchema,
  PersistedFlowSnapshotSchema,
  PersonalizationDraftSchema,
  buildHouseholdInviteUrl,
  buildOriginDeepLinkUrl,
  createScopedSentryScrubbers,
  extractOAuthAvatarUrl,
  extractOwnedAvatarStoragePath,
  isSafeAvatarUrl,
  isSyntheticPreviewHouseholdId,
  parseHouseholdIdParam,
  parseInviteCodeParam,
  parseOriginDeepLinkParam,
  sanitizeTelemetryContext,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryLog,
  scrubSentrySpan,
  scrubSensitiveText,
  scrubTelemetryTextWithUrls,
  scrubUrlOrQueryString,
} from "./navigation";

describe("deep-link parsers", () => {
  it("resolves valid origin_id strings and first elements of arrays", () => {
    expect(parseOriginDeepLinkParam("ahmedabad-navrangpura")?.id).toBe("ahmedabad-navrangpura");
    expect(parseOriginDeepLinkParam(["vadodara-alkapuri", "surat-vesu"])?.id).toBe(
      "vadodara-alkapuri",
    );
    expect(parseOriginDeepLinkParam("  surat-vesu  ")?.id).toBe("surat-vesu");
  });

  it("rejects unknown, empty, or malformed origin_id values", () => {
    expect(parseOriginDeepLinkParam(undefined)).toBeNull();
    expect(parseOriginDeepLinkParam("")).toBeNull();
    expect(parseOriginDeepLinkParam("unknown-city")).toBeNull();
    expect(parseOriginDeepLinkParam("https://evil.test/phish")).toBeNull();
    expect(parseOriginDeepLinkParam(123)).toBeNull();
  });

  it("validates household invite codes (12-char hex and mock codes)", () => {
    expect(parseInviteCodeParam("a1b2c3d4e5f6")).toBe("a1b2c3d4e5f6");
    expect(parseInviteCodeParam("  mockinv0001  ")).toBe("mockinv0001");
    expect(parseInviteCodeParam(["mock_code-1"])).toBe("mock_code-1");

    expect(parseInviteCodeParam("short")).toBeNull();
    expect(parseInviteCodeParam("has space")).toBeNull();
    expect(parseInviteCodeParam("https://wa.me/123456")).toBeNull();
    expect(parseInviteCodeParam(null)).toBeNull();
  });

  it("validates household route IDs", () => {
    const uuid = "20000000-0000-4000-8000-000000000001";
    expect(parseHouseholdIdParam(uuid)).toBe(uuid);
    expect(parseHouseholdIdParam("mock_hh_1")).toBe("mock_hh_1");
    expect(parseHouseholdIdParam("")).toBeNull();
    expect(parseHouseholdIdParam("../etc/passwd")).toBeNull();
    expect(HouseholdIdSchema.safeParse("hh?foo=bar").success).toBe(false);
    expect(InviteCodeSchema.safeParse("abc123").success).toBe(true);
  });
});

describe("canonical deep-link URL builders", () => {
  it("builds Flow A origin deep-link URLs and strips trailing slashes", () => {
    expect(buildOriginDeepLinkUrl("ahmedabad-navrangpura")).toBe(
      `${DEFAULT_APP_ORIGIN}/?origin_id=ahmedabad-navrangpura`,
    );
    expect(buildOriginDeepLinkUrl("surat-vesu", "https://preview.secondhome.app/")).toBe(
      "https://preview.secondhome.app/?origin_id=surat-vesu",
    );
    expect(() => buildOriginDeepLinkUrl("not-a-place")).toThrow();
    expect(() => buildOriginDeepLinkUrl("surat-vesu", "javascript:alert(1)")).toThrow();
    expect(() => buildOriginDeepLinkUrl("surat-vesu", "not a url")).toThrow();
    expect(() =>
      buildOriginDeepLinkUrl("surat-vesu", "https://preview.secondhome.app/?campaign=qr"),
    ).toThrow();
    expect(() =>
      buildOriginDeepLinkUrl("surat-vesu", "https://preview.secondhome.app/#section"),
    ).toThrow();
  });

  it("builds Flow B household invite URLs", () => {
    expect(buildHouseholdInviteUrl("mockinv0001")).toBe(
      `${DEFAULT_APP_ORIGIN}/join-household?code=mockinv0001`,
    );
    expect(() => buildHouseholdInviteUrl("bad code!")).toThrow();
    expect(() => buildHouseholdInviteUrl("mockinv0001", "ftp://secondhome.app")).toThrow();
    expect(() =>
      buildHouseholdInviteUrl("mockinv0001", "https://secondhome.app/?foo=bar"),
    ).toThrow();
  });
});

describe("discovery filter and persisted flow schemas", () => {
  it("keeps discovery radius options within the 25-mile privacy clamp", () => {
    const maxMeters = Math.max(...DISCOVERY_RADIUS_OPTIONS_MILES) * 1609.344;
    expect(Math.round(maxMeters)).toBeLessThanOrEqual(MAX_CURRENT_RADIUS_METERS + 1);
  });

  it("applies safe defaults and rejects out-of-range radii", () => {
    expect(DiscoveryFiltersSchema.parse({})).toEqual(DEFAULT_DISCOVERY_FILTERS);
    expect(
      DiscoveryFiltersSchema.parse({
        originMode: "all_gujarat",
        radiusMiles: 25,
        ageBrackets: ["30s"],
        lifeStages: ["family_young_kids"],
      }),
    ).toEqual({
      originMode: "all_gujarat",
      radiusMiles: 25,
      ageBrackets: ["30s"],
      lifeStages: ["family_young_kids"],
      connectionView: "all",
    });
    expect(DiscoveryFiltersSchema.parse({ connectionView: "my_circle" }).connectionView).toBe(
      "my_circle",
    );
    expect(DiscoveryFiltersSchema.parse({ connectionView: "new_neighbors" }).connectionView).toBe(
      "new_neighbors",
    );
    expect(DiscoveryFiltersSchema.safeParse({ connectionView: "friends_only" }).success).toBe(
      false,
    );
    expect(DiscoveryFiltersSchema.safeParse({ radiusMiles: 50 }).success).toBe(false);
  });

  it("rejects duplicate interests and enforces max 3 items", () => {
    expect(
      PersonalizationDraftSchema.safeParse({
        ageBracket: "30s",
        lifeStage: "couple",
        interests: ["Cricket", "Cricket"],
      }).success,
    ).toBe(false);
    expect(
      PersonalizationDraftSchema.safeParse({
        ageBracket: "30s",
        lifeStage: "couple",
        interests: ["Cricket", "Food & Chai", "Parenting"],
      }).success,
    ).toBe(true);
  });

  it("validates persisted non-sensitive mobile flow snapshots", () => {
    const valid = {
      phase: "blurred_preview",
      confirmedNeighborhood: {
        label: "Medical Center",
        fuzzedCenter: { lat: 29.5215, lng: -98.5647 },
      },
      selectedOriginId: "ahmedabad-navrangpura",
      pendingInviteCode: "mockinv0001",
      isAuthenticated: false,
      hasCompletedPersonalization: false,
      personalization: {
        ageBracket: "30s",
        lifeStage: "family_young_kids",
        interests: ["Cricket", "Food & Chai"],
      },
      filters: DEFAULT_DISCOVERY_FILTERS,
    };

    expect(PersistedFlowSnapshotSchema.safeParse(valid).success).toBe(true);
    expect(
      PersistedFlowSnapshotSchema.safeParse({
        ...valid,
        personalization: {
          ...valid.personalization,
          interests: ["Cricket", "Food & Chai", "Parenting", "Tech / Healthcare"],
        },
      }).success,
    ).toBe(false);
  });
});

describe("mobile safety & telemetry helpers", () => {
  it("identifies synthetic preview household IDs", () => {
    expect(isSyntheticPreviewHouseholdId("preview_0")).toBe(true);
    expect(isSyntheticPreviewHouseholdId("preview_12")).toBe(true);
    expect(isSyntheticPreviewHouseholdId("20000000-0000-4000-8000-000000000001")).toBe(false);
    expect(isSyntheticPreviewHouseholdId("mock_hh_1")).toBe(false);
  });

  it("allows only valid HTTPS avatar URLs", () => {
    expect(isSafeAvatarUrl("https://cdn.example.com/avatar.jpg")).toBe(true);
    expect(isSafeAvatarUrl("  https://cdn.example.com/a/b.png?v=1  ")).toBe(true);
    expect(isSafeAvatarUrl("http://cdn.example.com/avatar.jpg")).toBe(false);
    expect(isSafeAvatarUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeAvatarUrl("data:image/png;base64,abc")).toBe(false);
    expect(isSafeAvatarUrl("file:///tmp/avatar.png")).toBe(false);
    expect(isSafeAvatarUrl("")).toBe(false);
    expect(isSafeAvatarUrl("   ")).toBe(false);
    expect(isSafeAvatarUrl(null)).toBe(false);
    expect(isSafeAvatarUrl(undefined)).toBe(false);
    expect(isSafeAvatarUrl("not a url")).toBe(false);
  });

  it("scrubs tokens, phones, and GPS coordinates from telemetry text", () => {
    const raw =
      "Auth Bearer eyJhbGciOiJIUzI1NiJ9.abc.xyz failed for +1 (210) 555-0199 at 29.5215, -98.5647";
    const scrubbed = scrubSensitiveText(raw);
    expect(scrubbed).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(scrubbed).not.toContain("210");
    expect(scrubbed).not.toContain("29.5215");
    expect(scrubbed).not.toContain("-98.5647");
    expect(scrubbed).toContain("Bearer [REDACTED]");
    expect(scrubbed).toContain("[PHONE_REDACTED]");
    expect(scrubbed).toContain("[COORD_REDACTED]");

    const indianRaw = "Contact +91 98765 43210 or 98765-43210 or 91 98765 43210";
    const indianScrubbed = scrubSensitiveText(indianRaw);
    expect(indianScrubbed).not.toContain("98765");
    expect(indianScrubbed).not.toContain("43210");
    expect(indianScrubbed).toBe("Contact [PHONE_REDACTED] or [PHONE_REDACTED] or [PHONE_REDACTED]");

    const intlRaw = "UK office +44 20 7946 0958 or +49 30 901820";
    const intlScrubbed = scrubSensitiveText(intlRaw);
    expect(intlScrubbed).not.toContain("7946");
    expect(intlScrubbed).not.toContain("901820");
    expect(intlScrubbed).toBe("UK office [PHONE_REDACTED] or [PHONE_REDACTED]");
  });

  it("redacts sensitive keys and truncates deep telemetry context", () => {
    const sanitized = sanitizeTelemetryContext({
      scope: "blurred_preview",
      radiusMiles: 10,
      matchCount: 4,
      phone_e164: "+12105550199",
      exact_current_geog: "POINT(-98.5 29.5)",
      lat: 29.5124,
      lng: -98.5742,
      GPSLatitude: 29.5124,
      coordinates: [29.521512, -98.564712],
      accessToken: "secret",
      APIKey: "sk-test-redacted",
      apiKey: "sk-test-redacted",
      authorization: "Bearer abc.def.ghi",
      note: "call 210-555-0144",
      intlMessage: "reach us at +44 20 7946 0958",
      nested: { a: { b: { c: { d: "too deep" } } } },
    }) as Record<string, unknown>;

    expect(sanitized.scope).toBe("blurred_preview");
    expect(sanitized.radiusMiles).toBe(10);
    expect(sanitized.matchCount).toBe(4);
    expect(sanitized.phone_e164).toBe("[REDACTED]");
    expect(sanitized.exact_current_geog).toBe("[REDACTED]");
    expect(sanitized.lat).toBe("[REDACTED]");
    expect(sanitized.lng).toBe("[REDACTED]");
    expect(sanitized.GPSLatitude).toBe("[REDACTED]");
    expect(sanitized.coordinates).toBe("[REDACTED]");
    expect(sanitized.accessToken).toBe("[REDACTED]");
    expect(sanitized.APIKey).toBe("[REDACTED]");
    expect(sanitized.apiKey).toBe("[REDACTED]");
    expect(sanitized.authorization).toBe("[REDACTED]");
    expect(sanitized.note).toBe("call [PHONE_REDACTED]");
    expect(sanitized.intlMessage).toBe("reach us at [PHONE_REDACTED]");
    const nested = sanitized.nested as { a: { b: { c: unknown } } };
    expect(nested.a.b.c).toBe("[TRUNCATED]");
  });

  it("extracts validated OAuth avatar URLs from user_metadata", () => {
    expect(
      extractOAuthAvatarUrl({
        avatar_url: "https://lh3.googleusercontent.com/a/photo.jpg",
        picture: "https://other.example.com/pic.jpg",
      }),
    ).toBe("https://lh3.googleusercontent.com/a/photo.jpg");
    expect(
      extractOAuthAvatarUrl({
        avatar_url: "http://insecure.example.com/photo.jpg",
        picture: "https://lh3.googleusercontent.com/a/fallback.jpg",
      }),
    ).toBe("https://lh3.googleusercontent.com/a/fallback.jpg");
    expect(
      extractOAuthAvatarUrl({
        avatar_url: `https://example.com/${"a".repeat(520)}.jpg`,
      }),
    ).toBeNull();
    expect(extractOAuthAvatarUrl(null)).toBeNull();
  });

  it("extracts owned avatar storage paths and rejects traversal or foreign owners", () => {
    const userId = "20000000-0000-4000-8000-000000000001";
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/storage/v1/object/public/avatars/${userId}/abc-123.jpg`,
        userId,
      ),
    ).toBe(`${userId}/abc-123.jpg`);
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/storage/v1/object/public/avatars/other-user/abc-123.jpg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/storage/v1/object/public/avatars/${userId}/../other/a.jpg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/storage/v1/object/public/avatars/${userId}/sub/a.jpg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/storage/v1/object/public/avatars/${userId}/bad.svg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/storage/v1/object/public/other-bucket/${userId}/abc.jpg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `https://xyz.supabase.co/foo/storage/v1/object/public/avatars/${userId}/abc.jpg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `HTTPS://xyz.supabase.co/storage/v1/object/public/avatars/${userId}/abc.jpg`,
        userId,
      ),
    ).toBeNull();
    expect(
      extractOwnedAvatarStoragePath(
        `https://example.com?image=/storage/v1/object/public/avatars/${userId}/photo.jpg`,
        userId,
      ),
    ).toBeNull();
  });

  it("scrubs sensitive tokens, phone numbers, and coordinates from Sentry events and breadcrumbs", () => {
    const breadcrumb = scrubSentryBreadcrumb({
      message: "POST Bearer eyJhbGciOiJIUzI1NiJ9.abc.xyz at 29.5215, -98.5647",
      data: {
        phone_e164: "+12105550199",
        url: "https://getsecondhome.com/map?lat=29%2E5215&lng=-98%2E5647&phone=%2B12105550199",
        status: 500,
      },
    });
    expect(breadcrumb.message).toBe("POST Bearer [REDACTED] at [COORD_REDACTED], [COORD_REDACTED]");
    expect(breadcrumb.data).toEqual({
      phone_e164: "[REDACTED]",
      url: "https://getsecondhome.com/map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D&phone=%5BREDACTED%5D",
      status: 500,
    });

    const event = scrubSentryEvent({
      message: "Call +1 (210) 555-0199 failed",
      exception: {
        values: [{ value: "Error at 29.5215, -98.5647 with Bearer secret.token" }],
      },
      breadcrumbs: [breadcrumb],
      extra: { exact_current_geog: "POINT(-98.5 29.5)", route: "/api/test" },
      contexts: {
        trace: {
          trace_id: "1234567890abcdef1234567890abcdef",
          span_id: "1234567890123456",
          parent_span_id: "9876543210fedcba",
          profile_id: "12345678-1234-4567-8901-123456789012",
        },
        location: { lat: 29.5, lng: -98.5 },
      },
      request: {
        url: "https://getsecondhome.com/?lat=29%2E5215&lng=-98%2E5647&phone=%2B12105550199",
        query_string: "lat=29%2E5215&lng=-98%2E5647&note=call%20210-555-0199",
      },
    });
    expect(event.message).toBe("Call [PHONE_REDACTED] failed");
    expect(event.exception?.values?.[0]?.value).toBe(
      "Error at [COORD_REDACTED], [COORD_REDACTED] with Bearer [REDACTED]",
    );
    expect(event.extra).toEqual({ exact_current_geog: "[REDACTED]", route: "/api/test" });
    expect(event.contexts).toEqual({
      trace: {
        trace_id: "1234567890abcdef1234567890abcdef",
        span_id: "1234567890123456",
        parent_span_id: "9876543210fedcba",
        profile_id: "12345678-1234-4567-8901-123456789012",
      },
      location: { lat: "[REDACTED]", lng: "[REDACTED]" },
    });
    expect(event.request?.url).toBe(
      "https://getsecondhome.com/?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D&phone=%5BREDACTED%5D",
    );
    expect(event.request?.query_string).toBe(
      "lat=%5BREDACTED%5D&lng=%5BREDACTED%5D&note=call%20%5BPHONE_REDACTED%5D",
    );

    const span = scrubSentrySpan({
      description: "GET /?lat=29%2E5215&lng=-98%2E5647",
      data: {
        span_id: "1234567890123456",
        "url.full": "https://getsecondhome.com/?lat=29.5215&lng=-98.5647",
      },
    });
    expect(span.description).toBe("GET /?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D");
    expect(span.data?.span_id).toBe("1234567890123456");
    expect(span.data?.["url.full"]).toBe(
      "https://getsecondhome.com/?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D",
    );

    const log = scrubSentryLog({
      message: "Console error for +1 (210) 555-0199",
      attributes: { phone_e164: "+12105550199", component: "RootLayout" },
    });
    expect(log.message).toBe("Console error for [PHONE_REDACTED]");
    expect(log.attributes).toEqual({ phone_e164: "[REDACTED]", component: "RootLayout" });

    // Regression: clean request URL with sensitive Referer header
    const refererEvent = scrubSentryEvent({
      message: "Failed calling /map?lat=29%2E5215&lng=-98%2E5647&token=secret.token",
      exception: {
        values: [{ value: "GET /map?lat=29%2E5215&lng=-98%2E5647&token=secret.token" }],
      },
      request: {
        url: "https://getsecondhome.com/",
        headers: {
          Referer: "https://getsecondhome.com/map?lat=29.5215&lng=-98.5647",
          "User-Agent": "Mozilla/5.0",
        },
      },
    });
    expect(refererEvent.message).toBe(
      "Failed calling /map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D&token=%5BREDACTED%5D",
    );
    expect(refererEvent.exception?.values?.[0]?.value).toBe(
      "GET /map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D&token=%5BREDACTED%5D",
    );
    expect(refererEvent.request?.headers?.Referer).toBe(
      "https://getsecondhome.com/map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D",
    );
    expect(refererEvent.request?.headers?.["User-Agent"]).toBe("Mozilla/5.0");

    // Regression: parameter-style fragments vs ordinary anchors, and malformed trailing %
    const navBreadcrumb = scrubSentryBreadcrumb({
      message: "Navigated to https://getsecondhome.com/map?note=29%2E5215,-98%2E5647%",
      data: {
        to: "/map#lat=29.521&lng=-98.564",
        anchor: "/map#details",
      },
    });
    expect(navBreadcrumb.message).toContain("note=%5BCOORD_REDACTED%5D%2C%5BCOORD_REDACTED%5D");
    expect(navBreadcrumb.data?.to).toBe("/map#lat=%5BREDACTED%5D&lng=%5BREDACTED%5D");
    expect(navBreadcrumb.data?.anchor).toBe("/map#details");

    // Regression: streamed span format (name + attributes)
    const streamedSpan = scrubSentrySpan({
      name: "GET /map?lat=29%2E5215&lng=-98%2E5647",
      attributes: {
        span_id: "1234567890123456",
        "url.full": "https://getsecondhome.com/map?lat=29.5215&lng=-98.5647",
      },
    });
    expect(streamedSpan.name).toBe("GET /map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D");
    expect(streamedSpan.attributes?.span_id).toBe("1234567890123456");
    expect(streamedSpan.attributes?.["url.full"]).toBe(
      "https://getsecondhome.com/map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D",
    );

    // Regression: path-relative URLs, nested URLs in query values, unpaired surrogates, POST bodies, console args
    const complexEvent = scrubSentryEvent({
      message: "/map?note=\uD800",
      breadcrumbs: [
        scrubSentryBreadcrumb({
          data: {
            url: "map?lat=29.521&lng=-98.564",
            arguments: ["Failed calling /map?lat=29%2E5215&lng=-98%2E5647"],
          },
        }),
      ],
      request: {
        url: "https://getsecondhome.com/login?next=%2Fmap%3Flat%3D29.521%26lng%3D-98.564",
        data: JSON.stringify({ phone_e164: "+12105550199", lat: 29.5, lng: -98.5 }),
      },
    });
    expect(complexEvent.message).toBe("/map?note=%EF%BF%BD");
    expect(complexEvent.breadcrumbs?.[0]?.data?.url).toBe(
      "map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D",
    );
    expect(complexEvent.breadcrumbs?.[0]?.data?.arguments).toEqual([
      "Failed calling /map?lat=%5BREDACTED%5D&lng=%5BREDACTED%5D",
    ]);
    expect(complexEvent.request?.url).toBe(
      "https://getsecondhome.com/login?next=%2Fmap%3Flat%3D%255BREDACTED%255D%26lng%3D%255BREDACTED%255D",
    );
    expect(complexEvent.request?.data).toBe(
      JSON.stringify({ phone_e164: "[REDACTED]", lat: "[REDACTED]", lng: "[REDACTED]" }),
    );

    // Regression: JSON under "custom" key, form-encoded body, path-relative URL in prose, deep nesting
    const edgeCaseEvent = scrubSentryEvent({
      message: "Failed calling map?lat=29%2E5215&token=secret.token",
      extra: {
        custom: JSON.stringify({ token: "secret.token", lat: 29.5 }),
      },
      request: {
        data: "lat=29%2E5215&lng=-98%2E5647&token=secret.token",
      },
    });
    expect(edgeCaseEvent.message).toBe(
      "Failed calling map?lat=%5BREDACTED%5D&token=%5BREDACTED%5D",
    );
    expect(edgeCaseEvent.extra?.custom).toBe(
      JSON.stringify({ token: "[REDACTED]", lat: "[REDACTED]" }),
    );
    expect(edgeCaseEvent.request?.data).toBe(
      "lat=%5BREDACTED%5D&lng=%5BREDACTED%5D&token=%5BREDACTED%5D",
    );

    const deepUrlEvent = scrubSentryEvent({
      extra: {
        deepUrl: "/?next=".repeat(20) + "/map?lat=29.521",
        copy: "29.521",
      },
    });
    expect(deepUrlEvent.extra).toEqual({ "[REDACTED]": "[REDACTED]" });
    expect(JSON.stringify(deepUrlEvent)).not.toContain("29.521");

    // Regression: quoted relative URLs, HTTP/1.1 span fallback, object & tuple query_string
    const quotedAndTupleEvent = scrubSentryEvent({
      message: 'Failed calling "/map?token=secret.token"',
      request: {
        query_string: { token: "secret.token", page: "1" },
      },
    });
    expect(quotedAndTupleEvent.message).toBe('Failed calling "/map?token=%5BREDACTED%5D"');
    expect(quotedAndTupleEvent.request?.query_string).toEqual({
      token: "[REDACTED]",
      page: "1",
    });

    const tupleQueryEvent = scrubSentryEvent({
      request: {
        query_string: [
          ["token", "secret.token"],
          ["lat", "29.521"],
          ["page", "2"],
        ],
      },
    });
    expect(tupleQueryEvent.request?.query_string).toEqual([
      ["token", "[REDACTED]"],
      ["lat", "[REDACTED]"],
      ["page", "2"],
    ]);

    const httpVersionSpan = scrubSentrySpan({
      name: "GET /map?token=secret.token HTTP/1.1",
      description: "GET /map?lat=29%2E5215 HTTP/1.1",
    });
    expect(httpVersionSpan.name).toBe("GET /map?token=%5BREDACTED%5D HTTP/1.1");
    expect(httpVersionSpan.description).toBe("GET /map?lat=%5BREDACTED%5D HTTP/1.1");

    // Regression: JSON inside query values, request.cookies, URL authority credentials
    const credsAndCookiesEvent = scrubSentryEvent({
      request: {
        url: "https://alice:supersecret@example.com:8443/map?payload=%7B%22token%22%3A%22secret.token%22%7D&page=1",
        cookies: {
          phone_e164: "+12105550199",
          theme: "light",
        },
      },
      extra: {
        hostOnlyUrl: "https://bob:pw123@example.com",
      },
    });
    expect(credsAndCookiesEvent.request?.url).toBe(
      "https://example.com:8443/map?payload=%7B%22token%22%3A%22%5BREDACTED%5D%22%7D&page=1",
    );
    expect(credsAndCookiesEvent.request?.cookies).toBe("[REDACTED]");
    expect(credsAndCookiesEvent.extra?.hostOnlyUrl).toBe("https://example.com");

    // Regression: protocol-relative authority credentials, fragment-only refs, depth-limited JSON
    const protoAndFragBreadcrumb = scrubSentryBreadcrumb({
      data: {
        url: "//alice:supersecret@example.com/map",
        to: "#token=secret.token",
        anchor: "#details",
      },
    });
    expect(protoAndFragBreadcrumb.data?.url).toBe("//example.com/map");
    expect(protoAndFragBreadcrumb.data?.to).toBe("#token=%5BREDACTED%5D");
    expect(protoAndFragBreadcrumb.data?.anchor).toBe("#details");

    expect(
      scrubUrlOrQueryString("/map#/callback?payload=%7B%22token%22%3A%22secret.token%22%7D"),
    ).toContain("payload=%7B%22token%22%3A%22%5BREDACTED%5D%22%7D");

    const deepJsonFragmentEvent = scrubSentryEvent({
      message: "Redirected to /map#/callback?payload=%7B%22token%22%3A%22secret.token%22%7D",
    });
    expect(deepJsonFragmentEvent.message).not.toContain("secret.token");
    expect(deepJsonFragmentEvent.message).toBe("[REDACTED]");

    // Regression: preserve '+' in path/anchor, multi-segment relative URLs, protocol-relative in prose, malformed JSON, single-field form body
    expect(scrubUrlOrQueryString("https://example.com/a+b#section+one")).toBe(
      "https://example.com/a+b#section+one",
    );
    const pass8Event = scrubSentryEvent({
      message: "Failed calling api/map?token=secret.token and //alice:supersecret@example.com/map",
      request: {
        data: "payload=%7B%22token%22%3A%22secret.token%22%7D",
      },
    });
    expect(pass8Event.message).toBe(
      "Failed calling api/map?token=%5BREDACTED%5D and //example.com/map",
    );
    expect(pass8Event.request?.data).toBe("payload=%7B%22token%22%3A%22%5BREDACTED%5D%22%7D");

    const malformedJsonSimpleEvent = scrubSentryEvent({
      extra: {
        malformedJson: '{"token":"secret.token",}',
      },
    });
    expect(malformedJsonSimpleEvent.extra).toEqual({ "[REDACTED]": "[REDACTED]" });

    // Regression: query-only/fragment-only in prose, encoded path delimiters, JSON exception value, truncated JSON, stacktrace frames
    expect(scrubUrlOrQueryString("https://example.com/files/a%2Fb?page=1")).toBe(
      "https://example.com/files/a%2Fb?page=1",
    );
    const pass9Event = scrubSentryEvent({
      message: "Failed ?token=secret.token and #token=secret.token but kept #details",
      exception: {
        values: [
          {
            value: JSON.stringify({ token: "secret.token", lat: 29.5 }),
            stacktrace: {
              frames: [
                {
                  filename: "https://example.com/map?token=secret.token",
                  lineno: 1,
                  colno: 1234567,
                },
              ],
            },
          },
        ],
      },
    });
    expect(pass9Event.message).toBe(
      "Failed ?token=%5BREDACTED%5D and #token=%5BREDACTED%5D but kept #details",
    );
    expect(pass9Event.exception?.values?.[0]?.value).toBe(
      JSON.stringify({ token: "[REDACTED]", lat: "[REDACTED]" }),
    );
    expect(pass9Event.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
      filename: "https://example.com/map?token=%5BREDACTED%5D",
      lineno: 1,
      colno: 1234567,
    });

    const truncatedJsonEvent = scrubSentryEvent({
      request: {
        data: '{"token":"secret.token"',
      },
    });
    expect(truncatedJsonEvent.request?.data).toBe("[REDACTED]");

    // Regression: truncated JSON in message query value, form-encoded data inside query value
    expect(scrubUrlOrQueryString("/map?payload=%7B%22token%22%3A%22secret.token%22")).toBe(
      "[REDACTED]",
    );
    const pass10TruncatedEvent = scrubSentryEvent({
      message: "Failed /map?payload=%7B%22token%22%3A%22secret.token%22",
    });
    expect(pass10TruncatedEvent.message).toBe("[REDACTED]");

    const pass10Event = scrubSentryEvent({
      request: {
        url: "https://example.com/?payload=token%3Dsecret.token&ok=hello",
      },
    });
    expect(pass10Event.request?.url).toBe(
      "https://example.com/?payload=token%3D%255BREDACTED%255D&ok=hello",
    );

    // Regression: relative URLs with parameter-style fragments, matching debug_meta.images[*].code_file
    const pass11Breadcrumb = scrubSentryBreadcrumb({
      message: "Navigating to api/map#token=secret.token and api/map#details",
      data: {
        to: "api/map#token=secret.token",
        anchor: "api/map#details",
      },
    });
    expect(pass11Breadcrumb.message).toBe(
      "Navigating to api/map#token=%5BREDACTED%5D and api/map#details",
    );
    expect(pass11Breadcrumb.data?.to).toBe("api/map#token=%5BREDACTED%5D");
    expect(pass11Breadcrumb.data?.anchor).toBe("api/map#details");

    const pass11DebugMetaEvent = scrubSentryEvent({
      exception: {
        values: [
          {
            stacktrace: {
              frames: [
                {
                  abs_path: "https://example.com/app.js?token=secret.token",
                  lineno: 1,
                  colno: 42,
                },
              ],
            },
          },
        ],
      },
      debug_meta: {
        images: [
          {
            code_file: "https://example.com/app.js?token=secret.token",
          },
        ],
      },
    });
    expect(pass11DebugMetaEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]?.abs_path).toBe(
      "https://example.com/app.js?token=%5BREDACTED%5D",
    );
    expect(pass11DebugMetaEvent.debug_meta?.images?.[0]?.code_file).toBe(
      "https://example.com/app.js?token=%5BREDACTED%5D",
    );

    // Regression: bracket-prefixed prose vs malformed JSON, boxed String log/exception, sentry.message.parameter.N, logentry
    const bracketEvent = scrubSentryEvent({
      message: "[map] Tile request failed",
      logentry: {
        message: "Call %s on %s",
        formatted: "Call +12105550199 on mobile",
        params: ["+12105550199", "mobile"],
      },
      exception: {
        values: [{ value: new String("Auth Bearer secret.token failed") }],
      },
    });
    expect(bracketEvent.message).toBe("[map] Tile request failed");
    expect(bracketEvent.logentry?.params).toEqual(["[PHONE_REDACTED]", "mobile"]);
    expect(bracketEvent.exception?.values?.[0]?.value).toBe("Auth Bearer [REDACTED] failed");

    const truncatedArrayEvent = scrubSentryEvent({
      extra: {
        truncatedArray: '[{"token":"secret.token"}',
      },
    });
    expect(truncatedArrayEvent.extra).toEqual({ "[REDACTED]": "[REDACTED]" });

    const boxedLog = scrubSentryLog({
      message: new String("Bearer secret.token for user alice"),
      attributes: {
        "sentry.message.template": "Bearer %s for user %s",
        "sentry.message.parameter.0": "secret.token",
        "sentry.message.parameter.1": "alice",
      },
    });
    expect(boxedLog.message).toBe("Bearer [REDACTED] for user alice");
    expect(boxedLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(boxedLog.attributes?.["sentry.message.parameter.1"]).toBe("alice");

    // Regression: numeric log params, sentry.trace.parent_span_id, console arguments & logentry.params
    const numericLog = scrubSentryLog({
      message: new String("latitude 29.5215 phone 12105550199 count 42"),
      attributes: {
        "sentry.trace.parent_span_id": "1234567890123456",
        "sentry.message.parameter.0": 29.5215,
        "sentry.message.parameter.1": 12105550199,
        "sentry.message.parameter.2": 42,
      },
    });
    expect(numericLog.attributes?.["sentry.trace.parent_span_id"]).toBe("1234567890123456");
    expect(numericLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(numericLog.attributes?.["sentry.message.parameter.1"]).toBe("[REDACTED]");
    expect(numericLog.attributes?.["sentry.message.parameter.2"]).toBe(42);

    const consoleArgsBreadcrumb = scrubSentryBreadcrumb({
      message: "Bearer secret.token user alice",
      data: {
        arguments: ["Bearer", "secret.token", "user", "alice"],
      },
    });
    expect(consoleArgsBreadcrumb.message).toBe("Bearer [REDACTED] user alice");
    expect(consoleArgsBreadcrumb.data?.arguments).toEqual([
      "Bearer",
      "[REDACTED]",
      "user",
      "alice",
    ]);

    const logentryTokenEvent = scrubSentryEvent({
      logentry: {
        message: "Bearer %s for %s",
        formatted: "Bearer secret.token for alice",
        params: ["secret.token", "alice"],
      },
    });
    expect(logentryTokenEvent.logentry?.formatted).toBe("Bearer [REDACTED] for alice");
    expect(logentryTokenEvent.logentry?.params).toEqual(["[REDACTED]", "alice"]);

    // Regression: logentry without formatted, numeric bracket prefix in diagnostic message
    const logentryNoFormatted = scrubSentryEvent({
      message: "[500] Request failed",
      logentry: {
        message: "Bearer %s for %s",
        params: ["secret.token", "alice"],
      },
    });
    expect(logentryNoFormatted.message).toBe("[500] Request failed");
    expect(logentryNoFormatted.logentry?.params).toEqual(["[REDACTED]", "alice"]);

    // Regression: phone in query param name, dotted sensitive attribute keys in spans/logs
    const dottedAndKeyPhone = scrubSentrySpan({
      attributes: {
        "url.full": "https://getsecondhome.com/?contact%2B12105550199=1&page=2",
        "geo.latitude": 29.5,
        "auth.token": "secret.token",
        "http.status_code": 200,
      },
    });
    expect(dottedAndKeyPhone.attributes?.["url.full"]).toBe(
      "https://getsecondhome.com/?contact%5BPHONE_REDACTED%5D=1&page=2",
    );
    expect(dottedAndKeyPhone.attributes?.["geo.latitude"]).toBe("[REDACTED]");
    expect(dottedAndKeyPhone.attributes?.["auth.token"]).toBe("[REDACTED]");
    expect(dottedAndKeyPhone.attributes?.["http.status_code"]).toBe(200);

    // Regression: OAuth fragment before ?, prose key=value & inline JSON, timestamp prefixes, user/tags/transaction, frame.vars, whitespace text
    const oauthFragmentBreadcrumb = scrubSentryBreadcrumb({
      data: {
        to: "/map#access_token=abc123&next=/trips?page=1",
      },
    });
    expect(oauthFragmentBreadcrumb.data?.to).toBe(
      "/map#access_token=%5BREDACTED%5D&next=%2Ftrips%3Fpage%3D1",
    );

    const proseAndUserEvent = scrubSentryEvent({
      message:
        'Login failed: {"token":"secret.token"}, Refresh failed token=secret.token, Redirect failed: next=/map?token=secret.token',
      transaction: "GET /map?lat=29.521",
      user: { id: "u1", phone: "+12105550199" },
      tags: { phone: "+12105550199", region: "sa" },
      exception: {
        values: [
          {
            value: "[12:30:01] Request failed [2/5] Upload failed",
            stacktrace: {
              frames: [
                {
                  filename: "app.js",
                  vars: { token: "secret.token", lat: 29.5, ok: "yes" },
                },
              ],
            },
          },
        ],
      },
      extra: {
        reason: "Retry? no",
        detail: "status=failed for user",
        spacedNote: "token=abc def",
      },
    });
    expect(proseAndUserEvent.message).toBe(
      'Login failed: {"token":"[REDACTED]"}, Refresh failed token=[REDACTED], Redirect failed: next=/map?token=%5BREDACTED%5D',
    );
    expect(proseAndUserEvent.transaction).toBe("GET /map?lat=%5BREDACTED%5D");
    expect(proseAndUserEvent.user).toEqual({ id: "u1", phone: "[REDACTED]" });
    expect(proseAndUserEvent.tags).toEqual({ phone: "[REDACTED]", region: "sa" });
    expect(proseAndUserEvent.exception?.values?.[0]?.value).toBe(
      "[12:30:01] Request failed [2/5] Upload failed",
    );
    expect(proseAndUserEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]?.vars).toEqual({
      token: "[REDACTED]",
      lat: "[REDACTED]",
      ok: "yes",
    });
    expect(proseAndUserEvent.extra).toEqual({
      reason: "Retry? no",
      detail: "status=failed for user",
      spacedNote: "token=[REDACTED] def",
    });

    // Regression: nested JSON in prose, Authorization schemes (colon & equals), formatted console args, query_string param names across all 3 forms
    const pass16Event = scrubSentryEvent({
      message:
        'Auth failed: {"session":{"id":"abc123"}}, Authorization: Basic dXNlcjpwYXNz, authorization=Basic dXNlcjpwYXNz',
      request: {
        query_string: [
          ["contact+12105550199", "1"],
          ["page", "2"],
        ],
      },
    });
    expect(pass16Event.message).toBe(
      'Auth failed: {"session":"[REDACTED]"}, Authorization: [REDACTED], authorization=[REDACTED]',
    );
    expect(pass16Event.request?.query_string).toEqual([
      ["contact[PHONE_REDACTED]", "1"],
      ["page", "2"],
    ]);

    const pass16ObjQuery = scrubSentryEvent({
      request: {
        query_string: { "contact+12105550199": "1", page: "2" },
      },
    });
    expect(pass16ObjQuery.request?.query_string).toEqual({
      "contact[PHONE_REDACTED]": "1",
      page: "2",
    });

    const pass16ConsoleBreadcrumb = scrubSentryBreadcrumb({
      message: "Bearer %s secret.token",
      data: {
        arguments: ["Bearer %s", "secret.token", "ok"],
      },
    });
    expect(pass16ConsoleBreadcrumb.message).toBe("Bearer [REDACTED]");
    expect(pass16ConsoleBreadcrumb.data?.arguments).toEqual(["Bearer %s", "[REDACTED]", "ok"]);

    // Regression: depth-limited inline JSON in query, no-space Authorization:Basic, Object.create(null) param, incomplete & >8192 inline JSON
    expect(
      scrubTelemetryTextWithUrls(
        'Request failed Authorization:Basic dXNlcjpwYXNz and Auth failed: {"token":"secret.token"',
      ),
    ).toBe("[REDACTED]");
    expect(
      scrubTelemetryTextWithUrls(
        `Over limit: {"token":"secret.token","pad":"${"a".repeat(8200)}"}`,
      ),
    ).toBe("[REDACTED]");

    const pass17Event = scrubSentryEvent({
      exception: {
        values: [
          {
            value: "Request failed Authorization:Basic dXNlcjpwYXNz",
          },
        ],
      },
      logentry: {
        message: "Value %o and {0}",
        params: [Object.create(null)],
      },
      extra: {
        proseWithBraces: "Template {userId} failed",
      },
    });
    expect(pass17Event.exception?.values?.[0]?.value).toBe(
      "Request failed Authorization: [REDACTED]",
    );
    expect(pass17Event.logentry?.message).toBe("Value %o and {0}");
    expect(pass17Event.extra?.proseWithBraces).toBe("Template {userId} failed");

    const pass17OverflowEvent = scrubSentryEvent({
      message: "Failed /map?note=Auth%20failed%3A%20%7B%22token%22%3A%22secret.token%22%7D",
      extra: {
        copy: "secret.token",
      },
    });
    expect(JSON.stringify(pass17OverflowEvent)).not.toContain("secret.token");

    // Regression: quoted values (with escaped quotes), prefixed Authorization label, raw-message correlation alongside placeholders
    const pass18Event = scrubSentryEvent({
      message:
        'Login failed token="sec\\"ret.token" and Authorization: "Basic dXNlcjpwYXNz" and Request failed: Authorization: Basic dXNlcjpwYXNz',
    });
    expect(pass18Event.message).toBe(
      "Login failed token=[REDACTED] and Authorization: [REDACTED] and Request failed: Authorization: [REDACTED]",
    );

    const pass18ConsoleBreadcrumb = scrubSentryBreadcrumb({
      message: "HTTP %s failed timeout Bearer secret.token",
      data: {
        arguments: ["HTTP %s failed", "timeout", "Bearer", "secret.token"],
      },
    });
    expect(pass18ConsoleBreadcrumb.data?.arguments).toEqual([
      "HTTP %s failed",
      "timeout",
      "Bearer",
      "[REDACTED]",
    ]);

    // Regression: tracked removed values when substring survives, bracket-form query keys, idempotent redaction markers
    const substringSurvivesLog = scrubSentryLog({
      message: new String("Bearer abc123 for abc123-user"),
      attributes: {
        "sentry.message.parameter.0": "abc123",
        "sentry.message.parameter.1": "abc123-user",
      },
    });
    expect(substringSurvivesLog.message).toBe("Bearer [REDACTED] for abc123-user");
    expect(substringSurvivesLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(substringSurvivesLog.attributes?.["sentry.message.parameter.1"]).toBe("abc123-user");

    const bracketKeysEvent = scrubSentryEvent({
      message: "token=[REDACTED]",
      request: {
        url: "https://example.com/?token[]=secret.token&lat[]=29.5",
        query_string: { "token[]": "secret.token", page: "1" },
      },
    });
    expect(scrubSentryEvent(bracketKeysEvent).message).toBe("token=[REDACTED]");
    expect(bracketKeysEvent.request?.url).toBe(
      "https://example.com/?token%5B%5D=%5BREDACTED%5D&lat%5B%5D=%5BREDACTED%5D",
    );
    expect(bracketKeysEvent.request?.query_string).toEqual({
      "token[]": "[REDACTED]",
      page: "1",
    });

    // Regression: bracketed keys in prose, URL-removed secrets in console args, 50k '{' scan budget
    const bracketProseEvent = scrubSentryEvent({
      message: "Request rejected: token[]=secret.token and token[refresh]=secret.refresh",
    });
    expect(bracketProseEvent.message).toBe(
      "Request rejected: token[]=[REDACTED] and token[refresh]=[REDACTED]",
    );

    const urlConsoleBreadcrumb = scrubSentryBreadcrumb({
      message: "GET /map?token=%s",
      data: {
        arguments: ["GET /map?token=%s", "secret.token", "ok"],
      },
    });
    expect(urlConsoleBreadcrumb.message).toBe("GET /map?token=%5BREDACTED%5D");
    expect(urlConsoleBreadcrumb.data?.arguments).toEqual([
      "GET /map?token=%5BREDACTED%5D",
      "[REDACTED]",
      "ok",
    ]);

    const manyBracesBreadcrumb = scrubSentryBreadcrumb({
      message: `{"${"{".repeat(50000)}`,
    });
    expect(manyBracesBreadcrumb.message).toBe("[REDACTED]");

    const repeatedBracketsStart = Date.now();
    const repeatedBracketsBreadcrumb = scrubSentryBreadcrumb({
      message: "a[".repeat(50000),
    });
    expect(repeatedBracketsBreadcrumb.message).toBe("a[".repeat(50000));
    expect(Date.now() - repeatedBracketsStart).toBeLessThan(1000);

    const quotedSchemeLog = scrubSentryLog({
      message: 'Authorization: "Basic dXNlcjpwYXNz"',
      attributes: {
        "sentry.message.parameter.0": "dXNlcjpwYXNz",
        other: "safe",
      },
    });
    expect(quotedSchemeLog.message).toBe("Authorization: [REDACTED]");
    expect(quotedSchemeLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(quotedSchemeLog.attributes?.other).toBe("safe");

    const block = `{"pad":"${"a".repeat(8182)}"}`;
    const budgetExhaustedBreadcrumb = scrubSentryBreadcrumb({
      message: `Payloads ${(block + " ").repeat(4)}{"token":"secret.value"}`,
    });
    expect(budgetExhaustedBreadcrumb.message?.endsWith("[REDACTED]")).toBe(true);
    expect(budgetExhaustedBreadcrumb.message).not.toContain("secret.value");

    expect(scrubTelemetryTextWithUrls('Auth {"token":"secret.value"')).toBe("[REDACTED]");
    const wholeRedactedBreadcrumb = scrubSentryBreadcrumb({
      message: 'Auth {"token":"secret.value"',
      data: {
        arguments: ['Auth {"token":"secret.value"', "secret.value"],
      },
    });
    expect(wholeRedactedBreadcrumb.message).toBe("[REDACTED]");
    expect(wholeRedactedBreadcrumb.data).toEqual({
      "[REDACTED]": ["[REDACTED]", "[REDACTED]"],
    });

    const dottedStart = Date.now();
    expect(scrubSentryBreadcrumb({ message: `${"a.".repeat(20000)} status=failed` }).message).toBe(
      `${"a.".repeat(20000)} status=failed`,
    );
    expect(scrubSentryBreadcrumb({ message: `${"a.".repeat(20000)} status:failed` }).message).toBe(
      `${"a.".repeat(20000)} status:failed`,
    );
    expect(scrubUrlOrQueryString(`/map?${"a[".repeat(50000)}=1`)).toContain("/map?");
    expect(Date.now() - dottedStart).toBeLessThan(1000);

    const nestedParamBreadcrumb = scrubSentryBreadcrumb({
      message: "Bearer abc123 [object Object]",
      data: {
        arguments: ["Bearer abc123", { value: "abc123", safe: "ok" }],
      },
    });
    expect(nestedParamBreadcrumb.data?.arguments).toEqual([
      "Bearer [REDACTED]",
      { value: "[REDACTED]", safe: "ok" },
    ]);

    const sensitiveObjectLog = scrubSentryLog({
      message: 'Auth {"session":{"id":"abc123"}}',
      attributes: {
        "sentry.message.parameter.0": "abc123",
        safe: "ok",
      },
    });
    expect(sensitiveObjectLog.message).toBe('Auth {"session":"[REDACTED]"}');
    expect(sensitiveObjectLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(sensitiveObjectLog.attributes?.safe).toBe("ok");

    const negotiateAuthLog = scrubSentryLog({
      message: "Authorization: Negotiate opaqueCredential",
      attributes: {
        "sentry.message.parameter.0": "opaqueCredential",
        safe: "ok",
      },
    });
    expect(negotiateAuthLog.message).toBe("Authorization: [REDACTED]");
    expect(negotiateAuthLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(negotiateAuthLog.attributes?.safe).toBe("ok");

    const trailingArgsBreadcrumb = scrubSentryBreadcrumb({
      message: "Bearer secret.token secret.token safe",
      data: {
        arguments: ["Bearer %s", "secret.token", "secret.token", "safe"],
      },
    });
    expect(trailingArgsBreadcrumb.data?.arguments).toEqual([
      "Bearer %s",
      "[REDACTED]",
      "[REDACTED]",
      "safe",
    ]);

    const quotedSchemeCredLog = scrubSentryLog({
      message: `Authorization: Bearer "secret.token" and Authorization: Bearer 'other.secret'`,
      attributes: {
        "sentry.message.parameter.0": "secret.token",
        "sentry.message.parameter.1": "other.secret",
      },
    });
    expect(quotedSchemeCredLog.message).toBe(
      "Authorization: [REDACTED] and Authorization: [REDACTED]",
    );
    expect(quotedSchemeCredLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(quotedSchemeCredLog.attributes?.["sentry.message.parameter.1"]).toBe("[REDACTED]");

    const pathPhoneLog = scrubSentryLog({
      message: "GET https://example.com/users/12105550199",
      attributes: {
        "sentry.message.parameter.0": 12105550199,
      },
    });
    expect(pathPhoneLog.message).toBe("GET https://example.com/users/%5BPHONE_REDACTED%5D");
    expect(pathPhoneLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");

    const styledConsoleBreadcrumb = scrubSentryBreadcrumb({
      message: "%cBearer %s color:red secret.token",
      data: {
        arguments: ["%cBearer %s", "color:red", "secret.token"],
      },
    });
    expect(styledConsoleBreadcrumb.message).toBe("Bearer [REDACTED]");
    expect(styledConsoleBreadcrumb.data?.arguments).toEqual([
      "%cBearer %s",
      "color:red",
      "[REDACTED]",
    ]);

    const userinfoBreadcrumb = scrubSentryBreadcrumb({
      message: "https://alice:secret.pass@example.com",
      data: {
        arguments: ["https://alice:secret.pass@example.com", "secret.pass"],
      },
    });
    expect(userinfoBreadcrumb.message).toBe("https://example.com");
    expect(userinfoBreadcrumb.data?.arguments).toEqual(["https://example.com", "[REDACTED]"]);

    const digestAuthEvent = scrubSentryEvent({
      message:
        'Authorization: Digest username="Mufasa", realm="testrealm@host.com", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", uri="/dir/index.html", response="6629fae49393a05397450978507c4ef1"',
    });
    expect(digestAuthEvent.message).toBe("Authorization: [REDACTED]");

    const structuredAssignmentEvent = scrubSentryEvent({
      message: 'session={"id":"abc123"} session=["xyz789"] payload={"id":"safe"}',
    });
    expect(structuredAssignmentEvent.message).toBe(
      'session=[REDACTED] session=[REDACTED] payload={"id":"safe"}',
    );

    const spacedSeparatorsEvent = scrubSentryEvent({
      message: "token = secret.token token\t=\tsecret.tab Authorization : Basic dXNlcjpwYXNz",
    });
    expect(spacedSeparatorsEvent.message).toBe(
      "token=[REDACTED] token=[REDACTED] Authorization: [REDACTED]",
    );

    const queryNestedJsonBreadcrumb = scrubSentryBreadcrumb({
      message: "GET /map?session=%7B%22id%22%3A%22abc123%22%7D abc123",
      data: {
        arguments: ["GET /map?session=%7B%22id%22%3A%22abc123%22%7D", "abc123", "safe"],
      },
    });
    expect(queryNestedJsonBreadcrumb.message).toBe("GET /map?session=%5BREDACTED%5D [REDACTED]");
    expect(queryNestedJsonBreadcrumb.data?.arguments).toEqual([
      "GET /map?session=%5BREDACTED%5D",
      "[REDACTED]",
      "safe",
    ]);

    const firstBreadcrumbPass = scrubSentryBreadcrumb({
      message: "token=abc123 safe",
      data: { arguments: ["token=abc123", "safe"] },
    });
    const secondBreadcrumbPass = scrubSentryBreadcrumb(firstBreadcrumbPass);
    expect(secondBreadcrumbPass).toEqual(firstBreadcrumbPass);
    expect(secondBreadcrumbPass).toEqual({
      message: "token=[REDACTED] safe",
      data: { arguments: ["token=%5BREDACTED%5D", "safe"] },
    });

    const unterminatedEvent = scrubSentryEvent({
      message: 'Request failed token="secret.token',
      logentry: {
        message: 'Authorization: "Basic dXNlcjpwYXNz',
        params: ["other-param"],
      },
    });
    expect(unterminatedEvent.message).toBe("Request failed token=[REDACTED]");
    expect(unterminatedEvent.logentry?.message).toBe("Authorization: [REDACTED]");
    expect(unterminatedEvent.logentry?.params).toEqual(["[REDACTED]"]);

    const stackFrameEvent = scrubSentryEvent({
      exception: {
        values: [
          {
            value: "Boom",
            stacktrace: {
              frames: [
                {
                  filename: "https://example.com/app.js?token=secret.token",
                  function: "handleRequest(token=secret.token)",
                },
              ],
            },
          },
        ],
      },
    });
    expect(stackFrameEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
      filename: "https://example.com/app.js?token=%5BREDACTED%5D",
      function: "handleRequest(token=[REDACTED])",
    });

    const doubleJsonEvent = scrubSentryEvent({
      message: JSON.stringify(JSON.stringify({ token: "secret.token", ok: true })),
    });
    expect(doubleJsonEvent.message).toBe(
      JSON.stringify(JSON.stringify({ token: "[REDACTED]", ok: true })),
    );

    const nestedBodyAssignmentEvent = scrubSentryEvent({
      message: "Login failed body=access_token=opaqueCredential&expires_in=3600 status=failed",
    });
    expect(nestedBodyAssignmentEvent.message).toBe(
      "Login failed body=access_token=[REDACTED]&expires_in=3600 status=failed",
    );

    const repeatedSecretLog = scrubSentryLog({
      message: "Bearer secret.token secret.token safe token=abc123 abc123-user",
    });
    expect(repeatedSecretLog.message).toBe(
      "Bearer [REDACTED] [REDACTED] safe token=[REDACTED] abc123-user",
    );

    const digestParamCorrelationLog = scrubSentryLog({
      message: 'Authorization: Digest username="alice", response="opaqueCredential"',
      attributes: {
        "sentry.message.parameter.0": "opaqueCredential",
        safe: "ok",
      },
    });
    expect(digestParamCorrelationLog.message).toBe("Authorization: [REDACTED]");
    expect(digestParamCorrelationLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(digestParamCorrelationLog.attributes?.safe).toBe("ok");

    const deepNestedAssignmentEvent = scrubSentryEvent({
      message: "Login failed body=payload=data=access_token=opaqueCredential",
      extra: {
        copy: "opaqueCredential",
      },
    });
    expect(deepNestedAssignmentEvent.message).not.toContain("opaqueCredential");
    expect(JSON.stringify(deepNestedAssignmentEvent)).not.toContain("opaqueCredential");

    const jsonCopyBeforeTokenLog = scrubSentryLog({
      message: '{"copy":"secret.token","token":"secret.token"}',
    });
    expect(jsonCopyBeforeTokenLog.message).toBe('{"copy":"[REDACTED]","token":"[REDACTED]"}');

    const jsonTokenBeforeCopyLog = scrubSentryLog({
      message: '{"token":"secret.token","copy":"secret.token"}',
    });
    expect(jsonTokenBeforeCopyLog.message).toBe('{"token":"[REDACTED]","copy":"[REDACTED]"}');

    const errorTypeEvent = scrubSentryEvent({
      exception: {
        values: [
          {
            type: "AuthError(token=secret.token)",
            value: "Failed",
            stacktrace: {
              frames: [{ filename: "https://example.com/bundle.js?token=secret.token" }],
            },
          },
        ],
      },
    });
    expect(errorTypeEvent.exception?.values?.[0]?.type).toBe("AuthError(token=[REDACTED])");
    expect(errorTypeEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]?.filename).toBe(
      "https://example.com/bundle.js?token=%5BREDACTED%5D",
    );

    const escapedJsonCopyEvent = scrubSentryEvent({
      message: JSON.stringify({ copy: 'a"b\\c', password: 'a"b\\c' }),
    });
    expect(escapedJsonCopyEvent.message).toBe('{"copy":"[REDACTED]","password":"[REDACTED]"}');

    expect(scrubUrlOrQueryString("https://example.com/?token=secret.token&note=secret.token")).toBe(
      "https://example.com/?token=%5BREDACTED%5D&note=%5BREDACTED%5D",
    );
    expect(
      scrubUrlOrQueryString("https://example.com/?note=secret.token&token=secret.token&page=1"),
    ).toBe("https://example.com/?note=%5BREDACTED%5D&token=%5BREDACTED%5D&page=1");

    const embeddedCorrelatedParamLog = scrubSentryLog({
      message: "Bearer secret.token; detail secret.token; token=abc123",
      attributes: {
        "sentry.message.parameter.0": "detail secret.token",
        "sentry.message.parameter.1": "abc123-user",
      },
    });
    expect(embeddedCorrelatedParamLog.message).toBe(
      "Bearer [REDACTED]; detail [REDACTED]; token=[REDACTED]",
    );
    expect(embeddedCorrelatedParamLog.attributes?.["sentry.message.parameter.0"]).toBe(
      "detail [REDACTED]",
    );
    expect(embeddedCorrelatedParamLog.attributes?.["sentry.message.parameter.1"]).toBe(
      "abc123-user",
    );

    const embeddedEncodedUrlEvent = scrubSentryEvent({
      message: "Failed /map?token=opaque%2fcredential&note=opaque%2fcredential",
    });
    expect(embeddedEncodedUrlEvent.message).toBe(
      "Failed /map?token=%5BREDACTED%5D&note=%5BREDACTED%5D",
    );

    const escapedSecret = 'a"b\\c';
    const splitInlineJsonEvent = scrubSentryEvent({
      message: `Copy ${JSON.stringify({ copy: escapedSecret })} Auth ${JSON.stringify({ password: escapedSecret })}`,
    });
    expect(splitInlineJsonEvent.message).toBe(
      'Copy {"copy":"[REDACTED]"} Auth {"password":"[REDACTED]"}',
    );

    const crossFieldEvent = scrubSentryEvent({
      message: "Bearer opaqueCredential",
      extra: { detail: "opaqueCredential", ok: "safe" },
      request: {
        query_string: [
          ["token", "tupleSecret"],
          ["note", "tupleSecret"],
        ],
      },
    });
    expect(crossFieldEvent.extra).toEqual({ detail: "[REDACTED]", ok: "safe" });
    expect(crossFieldEvent.request?.query_string).toEqual([
      ["token", "[REDACTED]"],
      ["note", "[REDACTED]"],
    ]);

    const crossFieldLog = scrubSentryLog({
      message: "Bearer logSecret",
      attributes: { detail: "logSecret", ok: "safe" },
    });
    expect(crossFieldLog.attributes).toEqual({ detail: "[REDACTED]", ok: "safe" });

    const crossFieldSpan = scrubSentrySpan({
      name: "GET /map?token=spanSecret",
      attributes: { detail: "spanSecret", ok: "safe" },
    });
    expect(crossFieldSpan.attributes).toEqual({ detail: "[REDACTED]", ok: "safe" });

    expect(
      scrubUrlOrQueryString("/reset/opaqueCredential?token=opaqueCredential#opaqueCredential"),
    ).toBe("/reset/%5BREDACTED%5D?token=%5BREDACTED%5D#%5BREDACTED%5D");

    const wholeParamLogEntryEvent = scrubSentryEvent({
      logentry: {
        message: "Failure",
        formatted: "Failure",
        params: ['{"token":"secret"', "secret"],
      },
    });
    expect(wholeParamLogEntryEvent.logentry?.params).toEqual(["[REDACTED]", "[REDACTED]"]);

    const encodedMessageLaterTokenLog = scrubSentryLog({
      message: "GET /map?note=opaque%2Fcredential",
      attributes: { token: "opaque/credential", ok: "safe" },
    });
    expect(encodedMessageLaterTokenLog.message).toBe("GET /map?note=%5BREDACTED%5D");
    expect(encodedMessageLaterTokenLog.attributes).toEqual({ token: "[REDACTED]", ok: "safe" });

    expect(scrubUrlOrQueryString("?token=opaqueCredential&opaqueCredential=1&page=2")).toBe(
      "?token=%5BREDACTED%5D&%5BREDACTED%5D=1&page=2",
    );

    const objQueryKeyEvent = scrubSentryEvent({
      request: {
        query_string: {
          token: "opaqueCredential",
          opaqueCredential: "1",
          page: "2",
        },
      },
    });
    expect(objQueryKeyEvent.request?.query_string).toEqual({
      token: "[REDACTED]",
      "[REDACTED]": "1",
      page: "2",
    });

    const encodedBreadcrumbUrlEvent = scrubSentryEvent({
      breadcrumbs: [{ data: { url: "/map?note=opaque%2Fcredential" } }],
      extra: { token: "opaque/credential" },
    });
    expect(encodedBreadcrumbUrlEvent.breadcrumbs?.[0]?.data?.url).toBe("/map?note=%5BREDACTED%5D");

    const scoped = createScopedSentryScrubbers();
    scoped.scrubBreadcrumb({ message: "Bearer opaqueCredential" });
    const laterScopedEvent = scoped.scrubEvent({
      extra: { detail: "opaqueCredential", ok: "safe" },
    });
    expect(laterScopedEvent.extra).toEqual({ detail: "[REDACTED]", ok: "safe" });

    const ringScoped = createScopedSentryScrubbers();
    const retainedBreadcrumbs = [
      ringScoped.scrubBreadcrumb({ message: "credentialAlpha" }),
      ringScoped.scrubBreadcrumb({ message: "Bearer credentialAlpha" }),
    ];
    for (let idx = 0; idx < 65; idx++) {
      retainedBreadcrumbs.push(
        ringScoped.scrubBreadcrumb({ message: `Bearer distinctSecretValue${idx}` }),
      );
    }
    const postEvictionEvent = ringScoped.scrubEvent({
      breadcrumbs: retainedBreadcrumbs,
    });
    expect(postEvictionEvent.breadcrumbs?.[0]?.message).toBe("[REDACTED]");

    const dynamicKeyEvent = scrubSentryEvent({
      message: "Bearer opaqueCredential",
      extra: { cache: { opaqueCredential: "safe" } },
      breadcrumbs: [{ data: { opaqueCredential: "safe" } }],
    });
    expect(dynamicKeyEvent.extra).toEqual({ cache: { "[REDACTED]": "safe" } });
    expect(dynamicKeyEvent.breadcrumbs?.[0]?.data).toEqual({ "[REDACTED]": "safe" });

    const dynamicKeyLog = scrubSentryLog({
      message: "Bearer opaqueCredential",
      attributes: { opaqueCredential: "safe" },
    });
    expect(dynamicKeyLog.attributes).toEqual({ "[REDACTED]": "safe" });

    const evictionBoundaryScoped = createScopedSentryScrubbers();
    const keptBreadcrumbs = [
      evictionBoundaryScoped.scrubBreadcrumb({ message: "Bearer credentialAlpha" }),
      evictionBoundaryScoped.scrubBreadcrumb({ message: "credentialAlpha" }),
    ];
    for (let idx = 0; idx < 100; idx++) {
      keptBreadcrumbs.push(
        evictionBoundaryScoped.scrubBreadcrumb({ message: `harmless breadcrumb ${idx}` }),
      );
    }
    const after100Event = evictionBoundaryScoped.scrubEvent({
      breadcrumbs: keptBreadcrumbs.slice(1),
    });
    expect(after100Event.breadcrumbs?.[0]?.message).toBe("[REDACTED]");

    const dynamicPhoneKeyLog = scrubSentryLog({
      message: "Lookup failed",
      attributes: { "contact+12105550199": "failed" },
    });
    expect(dynamicPhoneKeyLog.attributes).toEqual({ "contact[PHONE_REDACTED]": "failed" });

    const renewedScoped = createScopedSentryScrubbers();
    renewedScoped.scrubBreadcrumb({ message: "Bearer opaqueCredential" });
    for (let idx = 0; idx < 98; idx++) {
      renewedScoped.scrubBreadcrumb({ message: `harmless ${idx}` });
    }
    renewedScoped.scrubBreadcrumb({ message: "Bearer opaqueCredential" });
    renewedScoped.scrubBreadcrumb({ message: "harmless 99" });
    const postRenewalEvent = renewedScoped.scrubEvent({
      extra: { detail: "opaqueCredential", ok: "safe" },
    });
    expect(postRenewalEvent.extra).toEqual({ detail: "[REDACTED]", ok: "safe" });

    expect(scrubTelemetryTextWithUrls("session=['left]secret','rightSecret']")).toBe("[REDACTED]");
    const singleQuotedArrayEvent = scrubSentryEvent({
      message: "session=['left]secret','rightSecret']",
    });
    expect(singleQuotedArrayEvent.message).toBe("[REDACTED]");

    expect(
      scrubTelemetryTextWithUrls(`Payload {"session":'left}secret','copy':'rightSecret'}`),
    ).toBe("[REDACTED]");
    const singleQuotedInlineJsonEvent = scrubSentryEvent({
      message: `Payload {"session":'left}secret','copy':'rightSecret'}`,
    });
    expect(singleQuotedInlineJsonEvent.message).toBe("[REDACTED]");

    const multiWordParamEvent = scrubSentryEvent({
      logentry: {
        message: "password=%s",
        params: ["amber meadow", "safe"],
      },
    });
    expect(multiWordParamEvent.logentry?.params).toEqual(["[REDACTED]", "safe"]);

    const multiWordParamLog = scrubSentryLog({
      message: "password=amber meadow",
      attributes: {
        "sentry.message.parameter.0": "amber meadow",
        "sentry.message.parameter.1": "safe",
      },
    });
    expect(multiWordParamLog.message).toBe("password=[REDACTED]");
    expect(multiWordParamLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");
    expect(multiWordParamLog.attributes?.["sentry.message.parameter.1"]).toBe("safe");

    const pathParamSpan = scrubSentrySpan({
      description: "GET /map;token=opaqueCredential",
    });
    expect(pathParamSpan.description).toBe("GET /map%3Btoken%3D%5BREDACTED%5D");

    const numericMetaEvent = scrubSentryEvent({
      extra: { lat: 42 },
      exception: {
        values: [
          {
            value: "Boom",
            stacktrace: {
              frames: [{ filename: "app.js", lineno: 42, colno: 42 }],
            },
          },
        ],
      },
    });
    expect(numericMetaEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
      filename: "app.js",
      lineno: 42,
      colno: 42,
    });

    const transactionSpansEvent = scrubSentryEvent({
      request: { url: "/map?token=opaqueCredential" },
      spans: [{ span_id: "s1", data: { copy: "opaqueCredential", ok: "safe" } }],
    });
    expect(transactionSpansEvent.request?.url).toBe("/map?token=%5BREDACTED%5D");
    expect(transactionSpansEvent.spans?.[0]).toEqual({
      span_id: "s1",
      data: { copy: "[REDACTED]", ok: "safe" },
    });

    const multiWordPasswordLog = scrubSentryLog({
      message: "password=garden rose waterfall",
      attributes: {
        password: "garden rose waterfall",
        ok: "safe",
      },
    });
    expect(multiWordPasswordLog.message).toBe("password=[REDACTED]");
    expect(multiWordPasswordLog.attributes).toEqual({ password: "[REDACTED]", ok: "safe" });

    const sensitiveObjectParamEvent = scrubSentryEvent({
      logentry: {
        message: "token=%o",
        params: [{ value: "opaqueSecret" }],
      },
      extra: { copy: "opaqueSecret", ok: "safe" },
    });
    expect(sensitiveObjectParamEvent.logentry?.params).toEqual(["[REDACTED]"]);
    expect(sensitiveObjectParamEvent.extra).toEqual({ copy: "[REDACTED]", ok: "safe" });

    const cookieEvent = scrubSentryEvent({
      request: {
        cookies: { sid: "opaque-session" },
      },
      extra: { copy: "opaque-session" },
    });
    expect(cookieEvent.request?.cookies).toBe("[REDACTED]");
    expect(cookieEvent.extra).toEqual({ copy: "[REDACTED]" });

    expect(scrubUrlOrQueryString("https://opaque-secret.example.test/?token=opaque-secret")).toBe(
      "https://[REDACTED].example.test/?token=%5BREDACTED%5D",
    );

    const cookieHeaderEvent = scrubSentryEvent({
      message: "Cookie: theme=light; sid=opaque-session-value\nHost: example.com",
      extra: { copy: "opaque-session-value", ok: "safe" },
    });
    expect(cookieHeaderEvent.message).toBe("Cookie: [REDACTED]\nHost: example.com");
    expect(cookieHeaderEvent.extra).toEqual({ copy: "[REDACTED]", ok: "safe" });

    // Single-pass template formatting must not interpret {1} inside a substituted %s parameter
    const nestedPlaceholderBreadcrumb = scrubSentryBreadcrumb({
      message: "left=%s right=%s",
      data: {
        arguments: ["left=%s right=%s", "{1}", "+14155552671"],
      },
    });
    expect(nestedPlaceholderBreadcrumb.message).toBe("left={1} right=[PHONE_REDACTED]");

    // Sensitive keys must be checked before preserving correlation IDs
    const sensitiveTraceIdEvent = scrubSentryEvent({
      extra: {
        "session_token.trace_id": "abcdefabcdefabcdefabcdefabcdefab",
        "sentry.trace_id": "1234567890abcdef1234567890abcdef",
        copy: "abcdefabcdefabcdefabcdefabcdefab",
      },
    });
    expect(sensitiveTraceIdEvent.extra).toEqual({
      "session_token.trace_id": "[REDACTED]",
      "sentry.trace_id": "1234567890abcdef1234567890abcdef",
      copy: "[REDACTED]",
    });

    // Correlation redaction must match original field values against the complete tracker
    const partialShadowEvent = scrubSentryEvent({
      message: "token=alpha",
      extra: { copy: "alpha omega" },
      request: { data: { password: "alpha omega" } },
    });
    expect(partialShadowEvent.extra).toEqual({ copy: "[REDACTED]" });
    expect(partialShadowEvent.request?.data).toEqual({ password: "[REDACTED]" });

    // Passwords containing marker text must still be tracked and redacted across copies
    const markerInPasswordEvent = scrubSentryEvent({
      extra: {
        password: "***REDACTED_SECRET_ASSIGNMENT***",
        copy: "***REDACTED_SECRET_ASSIGNMENT***",
      },
    });
    expect(markerInPasswordEvent.extra).toEqual({
      password: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Numeric coordinate copies must be redacted while preserving frame lineno/colno
    const numericCoordEvent = scrubSentryEvent({
      extra: {
        lat: 29.5215,
        lng: -98.5647,
        copy: [29.5215, -98.5647],
      },
      exception: {
        values: [
          {
            stacktrace: {
              frames: [{ filename: "app.js", lineno: 29.5215, colno: 12 }],
            },
          },
        ],
      },
    });
    expect(numericCoordEvent.extra).toEqual({
      lat: "[REDACTED]",
      lng: "[REDACTED]",
      copy: ["[REDACTED]", "[REDACTED]"],
    });
    expect(numericCoordEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
      filename: "app.js",
      lineno: 29.5215,
      colno: 12,
    });

    // Sensitive template parameters inside quotes must be redacted
    const quotedParamEvent = scrubSentryEvent({
      logentry: {
        message: 'token="%s"',
        params: [{ value: "opaqueSecret" }],
      },
      extra: { copy: "opaqueSecret" },
    });
    expect(quotedParamEvent.logentry?.params).toEqual(["[REDACTED]"]);
    expect(quotedParamEvent.extra).toEqual({ copy: "[REDACTED]" });

    // Complete secret tracking must apply to original field values in breadcrumbs, spans, and logs
    const partialShadowBreadcrumb = scrubSentryBreadcrumb({
      message: "token=alpha",
      data: { copy: "alpha omega", password: "alpha omega" },
    });
    expect(partialShadowBreadcrumb.data).toEqual({
      copy: "[REDACTED]",
      password: "[REDACTED]",
    });

    const partialShadowSpan = scrubSentrySpan({
      description: "/?token=alpha",
      data: { copy: "alpha omega", password: "alpha omega" },
      attributes: { copy: "alpha omega", password: "alpha omega" },
    });
    expect(partialShadowSpan.data).toEqual({ copy: "[REDACTED]", password: "[REDACTED]" });
    expect(partialShadowSpan.attributes).toEqual({ copy: "[REDACTED]", password: "[REDACTED]" });

    const partialShadowLog = scrubSentryLog({
      message: "token=alpha",
      attributes: { copy: "alpha omega", password: "alpha omega" },
    });
    expect(partialShadowLog.attributes).toEqual({ copy: "[REDACTED]", password: "[REDACTED]" });

    // Individual cookie values in request.headers.Cookie and string request.cookies must be tracked
    const headerCookieStringEvent = scrubSentryEvent({
      request: {
        headers: { Cookie: "theme=light; sid=opaque-session-value" },
        cookies: "pref=dark; auth=opaque-cookie-secret",
      },
      extra: {
        copyHeader: "opaque-session-value",
        copyCookie: "opaque-cookie-secret",
      },
    });
    expect(headerCookieStringEvent.request?.headers).toEqual({ Cookie: "[REDACTED]" });
    expect(headerCookieStringEvent.request?.cookies).toBe("[REDACTED]");
    expect(headerCookieStringEvent.extra).toEqual({
      copyHeader: "[REDACTED]",
      copyCookie: "[REDACTED]",
    });

    // Matched correlated breadcrumbs must extend secret retention while unrelated secrets expire
    const scopedRetention = createScopedSentryScrubbers(100);
    scopedRetention.scrubBreadcrumb({ message: "Bearer opaqueCredential" });
    for (let i = 0; i < 98; i++) {
      scopedRetention.scrubBreadcrumb({ message: `harmless-${i}` });
    }
    scopedRetention.scrubBreadcrumb({ message: "opaqueCredential" });
    scopedRetention.scrubBreadcrumb({ message: "harmless-tail" });
    const retainedEvent = scopedRetention.scrubEvent({
      extra: { detail: "opaqueCredential" },
    });
    expect(retainedEvent.extra).toEqual({ detail: "[REDACTED]" });

    // Sensitive template assignments after URL ? / # delimiters must redact object params
    const urlTemplateParamEvent = scrubSentryEvent({
      logentry: {
        message: "GET /login?token=%o",
        params: [{ value: "opaqueSecret" }],
      },
      extra: { copy: "opaqueSecret" },
    });
    expect(urlTemplateParamEvent.logentry?.params).toEqual(["[REDACTED]"]);
    expect(urlTemplateParamEvent.extra).toEqual({ copy: "[REDACTED]" });

    // Whole-value redaction triggered later in event must repeat pass to redact breadcrumb args
    const lateWholeRedactionEvent = scrubSentryEvent({
      breadcrumbs: [
        {
          message: "ok",
          data: { arguments: ["opaqueArg"] },
        },
      ],
      request: {
        data: '{"token":"short"',
      },
    });
    expect(lateWholeRedactionEvent.breadcrumbs?.[0]?.data).toEqual({
      "[REDACTED]": ["[REDACTED]"],
    });

    // Repeated page seedUrl calls must not evict breadcrumb secrets from the ring
    const ringScrubbers = createScopedSentryScrubbers(100);
    ringScrubbers.scrubBreadcrumb({ message: "token=opaqueCredential" });
    for (let i = 0; i < 60; i++) {
      ringScrubbers.seedUrl("https://example.test/?token=pageCredential");
      ringScrubbers.scrubBreadcrumb({ message: `harmless-${i}` });
    }
    const nonEvictedEvent = ringScrubbers.scrubEvent({
      extra: { copy: "opaqueCredential", pageCopy: "pageCredential" },
    });
    expect(nonEvictedEvent.extra).toEqual({
      copy: "[REDACTED]",
      pageCopy: "[REDACTED]",
    });

    // Structured logs must redact complete sensitive parameters even when first word is < 4 chars
    const shortFirstWordLog = scrubSentryLog({
      message: "password=red blue green",
      attributes: {
        "sentry.message.template": "password=%s",
        "sentry.message.parameter.0": "red blue green",
      },
    });
    expect(shortFirstWordLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");

    // Encoded URL match in breadcrumb correlation must refresh secret retention
    const encodedRetentionScrubbers = createScopedSentryScrubbers(2);
    encodedRetentionScrubbers.scrubBreadcrumb({ data: { token: "opaque/credential" } });
    encodedRetentionScrubbers.scrubBreadcrumb({ data: { url: "/map?note=opaque%2Fcredential" } });
    encodedRetentionScrubbers.scrubBreadcrumb({ message: "harmless" });
    const encodedRetainedEvent = encodedRetentionScrubbers.scrubEvent({
      extra: { detail: "opaque/credential" },
    });
    expect(encodedRetainedEvent.extra).toEqual({ detail: "[REDACTED]" });

    // Short (< 4 char) secrets must redact exact whole-value copies without corrupting substrings
    const shortSecretEvent = scrubSentryEvent({
      extra: {
        token: "abc",
        copy: "abc",
        unrelated: "abc-user",
      },
    });
    expect(shortSecretEvent.extra).toEqual({
      token: "[REDACTED]",
      copy: "[REDACTED]",
      unrelated: "abc-user",
    });

    // Encoded URLs inside breadcrumb messages with whitespace must match & refresh retained secrets
    const encodedMsgRetention = createScopedSentryScrubbers(2);
    encodedMsgRetention.scrubBreadcrumb({ data: { token: "opaque/credential" } });
    encodedMsgRetention.scrubBreadcrumb({ message: "GET /map?note=opaque%2Fcredential" });
    encodedMsgRetention.scrubBreadcrumb({ message: "harmless" });
    const encodedMsgEvent = encodedMsgRetention.scrubEvent({
      extra: { detail: "opaque/credential" },
    });
    expect(encodedMsgEvent.extra).toEqual({ detail: "[REDACTED]" });

    // Short secrets (1-3 chars) seeded via seedUrl must be retained for exact-value matching
    const shortSeedScrubbers = createScopedSentryScrubbers();
    shortSeedScrubbers.seedUrl("/login?token=abc");
    shortSeedScrubbers.seedUrl("/login?secret=x");
    const shortSeedEvent = shortSeedScrubbers.scrubEvent({
      extra: { copy: "abc", single: "x", unrelated: "abc-user" },
    });
    expect(shortSeedEvent.extra).toEqual({
      copy: "[REDACTED]",
      single: "[REDACTED]",
      unrelated: "abc-user",
    });

    // RFC 6750 Bearer alphabet (~, +, /, =) must be redacted completely with correlated copies
    const rfc6750Event = scrubSentryEvent({
      message: "Bearer ~opaque+token/part==",
      extra: { copy: "~opaque+token/part==" },
    });
    expect(rfc6750Event.message).toBe("Bearer [REDACTED]");
    expect(rfc6750Event.extra).toEqual({ copy: "[REDACTED]" });

    // Serialized JSON inside sensitive keys must have contained scalars collected
    const serializedSessionEvent = scrubSentryEvent({
      extra: {
        session: '{"id":"opaqueSecret"}',
        copy: "opaqueSecret",
      },
    });
    expect(serializedSessionEvent.extra).toEqual({
      session: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Event-wide wholeValueRedacted from truncated request.data must redact logentry.params
    const lateWholeLogEvent = scrubSentryEvent({
      logentry: { message: "Failure", params: ["opaqueParam"] },
      request: { data: '{"token":"opaqueParam"' },
    });
    expect(lateWholeLogEvent.logentry?.params).toEqual(["[REDACTED]"]);

    // Log-entry wholeValueRedacted discovered in message must redact params even when formatted is safe
    const messageTruncatedLogEvent = scrubSentryEvent({
      logentry: {
        formatted: "Failure",
        message: '{"token":"opaqueParam"',
        params: ["opaqueParam"],
      },
    });
    expect(messageTruncatedLogEvent.logentry?.params).toEqual(["[REDACTED]"]);

    // Retained secrets must be available during local breadcrumb scrubbing before partial redaction
    const preRetainedScrubbers = createScopedSentryScrubbers();
    preRetainedScrubbers.scrubBreadcrumb({ data: { password: "alpha omega" } });
    const preRetainedSecond = preRetainedScrubbers.scrubBreadcrumb({
      message: "token=alpha",
      data: { copy: "alpha omega" },
    });
    expect(preRetainedSecond.data).toEqual({ copy: "[REDACTED]" });

    // Malformed request data with unrelated log parameter must redact logentry.params
    const unrelatedLogParamEvent = scrubSentryEvent({
      logentry: { message: "Failure", params: ["opaqueArg"] },
      request: { data: '{"token":"[REDACTED]"' },
    });
    expect(unrelatedLogParamEvent.logentry?.params).toEqual(["[REDACTED]"]);

    // Repeated sensitive breadcrumb must refresh retention in the ring
    const repeatedSensitiveScrubbers = createScopedSentryScrubbers(2);
    repeatedSensitiveScrubbers.scrubBreadcrumb({ data: { token: "opaqueRepeatedSecret" } });
    repeatedSensitiveScrubbers.scrubBreadcrumb({ data: { token: "opaqueRepeatedSecret" } });
    repeatedSensitiveScrubbers.scrubBreadcrumb({ message: "harmless" });
    const repeatedRetainedEvent = repeatedSensitiveScrubbers.scrubEvent({
      extra: { copy: "opaqueRepeatedSecret" },
    });
    expect(repeatedRetainedEvent.extra).toEqual({ copy: "[REDACTED]" });

    // Phone numbers in URL authorities must be scrubbed while preserving hostnames and ports
    const phoneAuthorityEvent = scrubSentryEvent({
      request: { url: "https://12105550199.example.test:8443/path" },
      spans: [{ description: "https://12105550199.example.test:8443/api" }],
    });
    expect(phoneAuthorityEvent.request?.url).toBe(
      "https://[PHONE_REDACTED].example.test:8443/path",
    );
    expect(phoneAuthorityEvent.spans?.[0]?.description).toBe(
      "https://[PHONE_REDACTED].example.test:8443/api",
    );

    // Query-only encoded breadcrumb must renew retention in the ring
    const queryOnlyRetention = createScopedSentryScrubbers(2);
    queryOnlyRetention.scrubBreadcrumb({ data: { token: "opaque/credential" } });
    queryOnlyRetention.scrubBreadcrumb({ message: "?note=opaque%2Fcredential" });
    queryOnlyRetention.scrubBreadcrumb({ message: "harmless" });
    const queryOnlyEvent = queryOnlyRetention.scrubEvent({
      extra: { detail: "opaque/credential" },
    });
    expect(queryOnlyEvent.extra).toEqual({ detail: "[REDACTED]" });

    // Encoded phone numbers in URL hostnames must be decoded and scrubbed while preserving port
    const encodedPhoneHostEvent = scrubSentryEvent({
      request: { url: "https://%31%32%31%30%35%35%35%30%31%39%39.example.test:8443/path" },
    });
    expect(encodedPhoneHostEvent.request?.url).toBe(
      "https://[PHONE_REDACTED].example.test:8443/path",
    );

    // %% escape must not consume a parameter; %j must be recognized as a sensitive parameter
    const escapedPercentEvent = scrubSentryEvent({
      logentry: {
        message: "%%s token=%o",
        params: [{ value: "opaqueSecret" }],
      },
      extra: { copy: "opaqueSecret" },
    });
    expect(escapedPercentEvent.logentry?.params).toEqual(["[REDACTED]"]);
    expect(escapedPercentEvent.extra).toEqual({ copy: "[REDACTED]" });

    const jsonSpecEvent = scrubSentryEvent({
      logentry: {
        message: "token=%j",
        params: [{ value: "opaqueSecret" }],
      },
      extra: { copy: "opaqueSecret" },
    });
    expect(jsonSpecEvent.logentry?.params).toEqual(["[REDACTED]"]);
    expect(jsonSpecEvent.extra).toEqual({ copy: "[REDACTED]" });

    // Sensitive assignment must still be redacted even if the key name was previously recorded as a secret
    const keyAsSecretEvent = scrubSentryEvent({
      message: "Bearer password",
      exception: {
        values: [{ value: "password=opaqueCredential" }],
      },
    });
    expect(keyAsSecretEvent.exception?.values?.[0]?.value).not.toContain("opaqueCredential");

    // Dotted cookie header keys in span/log attributes must track individual cookie values
    const dottedCookieSpan = scrubSentrySpan({
      attributes: {
        "http.request.header.cookie": "theme=light; sid=opaque-dotted-cookie",
        copy: "opaque-dotted-cookie",
      },
    });
    expect(dottedCookieSpan.attributes).toEqual({
      "http.request.header.cookie": "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Inline JSON keys must be preserved during preliminary correlated replacement
    const inlineJsonKeySecretEvent = scrubSentryEvent({
      message: "Bearer password",
      exception: {
        values: [{ value: 'Response: {"password":"opaqueCredential"}' }],
      },
    });
    expect(inlineJsonKeySecretEvent.exception?.values?.[0]?.value).not.toContain(
      "opaqueCredential",
    );

    // Enclosing prose parentheses around embedded URLs must be separated before query scrubbing
    const proseParenEvent = scrubSentryEvent({
      message: "Failed (https://example.test/?token=opaqueCredential)",
      extra: { copy: "opaqueCredential" },
    });
    expect(proseParenEvent.message).toBe("Failed (https://example.test/?token=%5BREDACTED%5D)");
    expect(proseParenEvent.extra).toEqual({ copy: "[REDACTED]" });

    // >32 secrets in a single breadcrumb must still retain and redact the 33rd secret
    const manySecretsScrubbers = createScopedSentryScrubbers();
    manySecretsScrubbers.scrubBreadcrumb({ message: "credentialOmega" });
    manySecretsScrubbers.scrubBreadcrumb({
      data: {
        session: Array.from({ length: 32 }, (_, idx) => `cred-${idx}`).concat("credentialOmega"),
      },
    });
    const manySecretsEvent = manySecretsScrubbers.scrubEvent({
      breadcrumbs: [{ message: "credentialOmega" }],
    });
    expect(manySecretsEvent.breadcrumbs?.[0]?.message).toBe("[REDACTED]");

    // Serialized JSON > 3 layers deep must fail closed
    const deepJson = JSON.stringify(
      JSON.stringify(JSON.stringify(JSON.stringify(JSON.stringify({ token: "deepSecret" })))),
    );
    const deepJsonEvent = scrubSentryEvent({ extra: { payload: deepJson } });
    expect(JSON.stringify(deepJsonEvent)).not.toContain("deepSecret");

    // Encoded phone numbers in relative paths without query/fragment must be scrubbed
    const relativePathPhoneEvent = scrubSentryEvent({
      message: "GET /users/%31%32%31%30%35%35%35%30%31%39%39",
    });
    expect(relativePathPhoneEvent.message).toBe("GET /users/%5BPHONE_REDACTED%5D");

    // Large trailing unmatched delimiters must trim in linear time without stalling
    const manyTrailingParens = `https://example.test/?token=fastSecret${")".repeat(50000)}`;
    const fastTrimmed = scrubSentryEvent({ message: manyTrailingParens }).message ?? "";
    expect(fastTrimmed).not.toContain("fastSecret");

    // Numeric correlation must apply to extra.timestamp while preserving frame lineno/colno
    const numericPathEvent = scrubSentryEvent({
      extra: { lat: 29.5215, timestamp: 29.5215 },
      exception: {
        values: [
          {
            stacktrace: {
              frames: [{ filename: "a.ts", lineno: 29.5215, colno: 10 }],
            },
          },
        ],
      },
    });
    expect(numericPathEvent.extra).toEqual({ lat: "[REDACTED]", timestamp: "[REDACTED]" });
    expect(numericPathEvent.exception?.values?.[0]?.stacktrace?.frames?.[0]?.lineno).toBe(29.5215);

    // Single-quoted JSON-like objects must fail closed while preserving brace diagnostics
    expect(scrubTelemetryTextWithUrls("Template {userId} failed")).toBe("Template {userId} failed");
    const singleQuoteJsonEvent = scrubSentryEvent({
      message: "Template {userId} failed",
      extra: { payload: "{'token':'opaqueSingleQuoteSecret'}" },
    });
    expect(singleQuoteJsonEvent.message).toBe("[REDACTED]");
    expect(JSON.stringify(singleQuoteJsonEvent.extra)).not.toContain("opaqueSingleQuoteSecret");

    // Secret retention overflow (>512 secrets) must fail closed on active breadcrumbs/events
    const overflowScrubbers = createScopedSentryScrubbers();
    overflowScrubbers.scrubBreadcrumb({ message: "credentialOmega" });
    overflowScrubbers.scrubBreadcrumb({
      data: {
        session: Array.from({ length: 520 }, (_, idx) => `cred-${idx}`).concat("credentialOmega"),
      },
    });
    const overflowEvent = overflowScrubbers.scrubEvent({
      breadcrumbs: [{ message: "credentialOmega" }],
    });
    expect(overflowEvent.breadcrumbs?.[0]?.message).toBe("[REDACTED]");

    // Dynamic keys in arbitrary context maps (e.g. extra.cache.transaction) must be eligible for correlation
    const dynamicSchemaKeyEvent = scrubSentryEvent({
      message: "Bearer transaction",
      extra: { cache: { transaction: "safe" } },
    });
    expect(dynamicSchemaKeyEvent.extra).toEqual({ cache: { "[REDACTED]": "safe" } });

    // Inline single-quoted JSON-like objects must fail closed while preserving brace diagnostics
    expect(scrubTelemetryTextWithUrls("Payload {'token':'opaqueInlineSingle'}")).toBe("[REDACTED]");
    const inlineSingleQuoteEvent = scrubSentryEvent({
      message: "Payload {'token':'opaqueInlineSingle'}",
    });
    expect(inlineSingleQuoteEvent.message).toBe("[REDACTED]");

    // Overflow fallback must cover exception, transaction, logentry, request, spans, debug_meta, and span.name
    const overflowAllEvent = overflowScrubbers.scrubEvent({
      transaction: "credentialOmega",
      logentry: {
        message: "credentialOmega",
        formatted: "credentialOmega",
        params: ["credentialOmega"],
      },
      exception: {
        values: [
          {
            value: "credentialOmega",
            stacktrace: { frames: [{ filename: "credentialOmega", lineno: 10 }] },
          },
        ],
      },
      request: { url: "https://example.test/credentialOmega", data: "credentialOmega" },
      spans: [{ name: "credentialOmega", description: "credentialOmega" }],
      debug_meta: { images: [{ code_file: "credentialOmega" }] },
    });
    expect(JSON.stringify(overflowAllEvent)).not.toContain("credentialOmega");
    const overflowSpan = overflowScrubbers.scrubSpan({
      name: "credentialOmega",
      description: "credentialOmega",
    });
    expect(overflowSpan.name).toBe("[REDACTED]");

    // Deep scalar collection overflow must fail closed on potential copies
    const deepScalarEvent = scrubSentryEvent({
      extra: {
        session: { a: { b: { c: { d: { id: "opaqueDeepSecret" } } } } },
        copy: "opaqueDeepSecret",
      },
    });
    expect(JSON.stringify(deepScalarEvent)).not.toContain("opaqueDeepSecret");

    // Numeric phone copies must match normalized phone digits while preserving status codes
    const numericPhoneCopyEvent = scrubSentryEvent({
      extra: {
        phone_e164: "+12105550199",
        copy: 12105550199,
        status: 200,
      },
    });
    expect(numericPhoneCopyEvent.extra).toEqual({
      phone_e164: "[REDACTED]",
      copy: "[REDACTED]",
      status: 200,
    });

    // Escaped JSON scalar string copies must be scrubbed before re-encoding
    const escapedScalarEvent = scrubSentryEvent({
      extra: {
        password: "line1\nsecret",
        copy: JSON.stringify("line1\nsecret"),
        safe: JSON.stringify("hello"),
      },
    });
    expect(JSON.stringify(escapedScalarEvent.extra)).not.toContain("line1");
    expect(escapedScalarEvent.extra?.safe).toBe(JSON.stringify("hello"));

    // Log-entry collection overflow must propagate to the event tracker
    const logEntryDeepEvent = scrubSentryEvent({
      logentry: {
        message: "token=%o",
        params: [{ a: { b: { c: { d: { id: "opaqueDeepSecret" } } } } }],
      },
      extra: {
        copy: "opaqueDeepSecret",
      },
    });
    expect(JSON.stringify(logEntryDeepEvent)).not.toContain("opaqueDeepSecret");

    // Seeded URL collection overflow must be preserved for scoped event scrubbing
    const seededDeepScrubbers = createScopedSentryScrubbers();
    seededDeepScrubbers.seedUrl(
      `https://getsecondhome.com/auth?session=${encodeURIComponent(
        JSON.stringify({ a: { b: { c: { d: { id: "opaqueDeepSecret" } } } } }),
      )}`,
    );
    const seededDeepEvent = seededDeepScrubbers.scrubEvent({
      extra: {
        copy: "opaqueDeepSecret",
      },
    });
    expect(JSON.stringify(seededDeepEvent)).not.toContain("opaqueDeepSecret");

    // Depth-4 serialized JSON in sensitive scalar collection must fail closed
    const depthFourJsonEvent = scrubSentryEvent({
      extra: {
        session: { a: { b: { c: { d: '{"id":"opaqueJsonAtDepth4"}' } } } },
        copy: "opaqueJsonAtDepth4",
      },
    });
    expect(JSON.stringify(depthFourJsonEvent)).not.toContain("opaqueJsonAtDepth4");

    // Preliminary secret replacement must not mask Bearer or bracketed sensitive keys
    const labelPreservingEvent = scrubSentryEvent({
      message: "token=Bearer",
      exception: {
        values: [{ value: "Bearer opaqueCredential" }],
      },
      extra: {
        note: "token=password password[refresh]=opaqueRefreshSecret",
      },
    });
    expect(JSON.stringify(labelPreservingEvent)).not.toContain("opaqueCredential");
    expect(JSON.stringify(labelPreservingEvent)).not.toContain("opaqueRefreshSecret");

    // Reserved sentry.message.template / sentry.message.parameter.* keys must be preserved even if "sentry" is a secret
    const reservedLogKeys = scrubSentryLog({
      message: "Bearer sentry",
      attributes: {
        "sentry.message.template": "User %s",
        "sentry.message.parameter.0": "alice",
      },
    });
    expect(reservedLogKeys.attributes?.["sentry.message.template"]).toBe("User %s");
    expect(reservedLogKeys.attributes?.["sentry.message.parameter.0"]).toBe("alice");

    // URL userinfo usernames (raw & decoded, with or without password) must normalize phone digits
    const urlUsernamePhoneEvent = scrubSentryEvent({
      request: {
        url: "https://+12105550199:pw@example.test",
      },
      extra: {
        copy: 12105550199,
        encodedCopy: 12105550188,
      },
      breadcrumbs: [
        {
          data: {
            url: "https://%2B12105550188@example.test",
          },
        },
      ],
    });
    expect(urlUsernamePhoneEvent.extra).toEqual({
      copy: "[REDACTED]",
      encodedCopy: "[REDACTED]",
    });

    // High-precision coordinates (7+ decimals) must be recorded before phone matching can obscure them
    const highPrecisionCoordEvent = scrubSentryEvent({
      message: "Location 29.1234567",
      extra: {
        copy: 29.1234567,
      },
    });
    expect(highPrecisionCoordEvent.message).toBe("Location [COORD_REDACTED]");
    expect(highPrecisionCoordEvent.extra).toEqual({
      copy: "[REDACTED]",
    });

    // Trailing-zero coordinates must also redact normalized numeric copies
    const trailingZeroCoordEvent = scrubSentryEvent({
      message: "Location 29.5215000",
      extra: {
        copy: 29.5215,
      },
    });
    expect(trailingZeroCoordEvent.message).toBe("Location [COORD_REDACTED]");
    expect(trailingZeroCoordEvent.extra).toEqual({
      copy: "[REDACTED]",
    });

    // Malformed JSON that prevents secret collection must fail closed across the event
    const malformedJsonEvent = scrubSentryEvent({
      message: '{"token":"[REDACTED]"opaqueCredential" }',
      extra: {
        copy: "opaqueCredential",
      },
    });
    expect(JSON.stringify(malformedJsonEvent)).not.toContain("opaqueCredential");

    // Valid sentry.replay_id with consecutive digits must be preserved on logs
    const replayLog = scrubSentryLog({
      message: "User action",
      attributes: {
        "sentry.replay_id": "12345678abcd4abc8abcabcdefabcdef",
        phone: "+12105550199",
      },
    });
    expect(replayLog.attributes?.["sentry.replay_id"]).toBe("12345678abcd4abc8abcabcdefabcdef");
    expect(replayLog.attributes?.phone).toBe("[REDACTED]");

    // Array-valued Cookie and Set-Cookie headers must extract individual cookie values for correlation
    const arrayCookieEvent = scrubSentryEvent({
      request: {
        headers: {
          Cookie: ["sid=opaque-session-value; other=opaque-other"],
          "Set-Cookie": ["refresh=opaque-refresh-value; Path=/; HttpOnly"],
        },
      },
      extra: {
        copy1: "opaque-session-value",
        copy2: "opaque-other",
        copy3: "opaque-refresh-value",
        ok: "safe",
      },
    });
    expect(arrayCookieEvent.request?.headers).toEqual({
      Cookie: "[REDACTED]",
      "Set-Cookie": "[REDACTED]",
    });
    expect(arrayCookieEvent.extra).toEqual({
      copy1: "[REDACTED]",
      copy2: "[REDACTED]",
      copy3: "[REDACTED]",
      ok: "safe",
    });

    // Sensitive object keys (phone/coord) must be collected for numeric correlation
    const sensitiveObjectKeyEvent = scrubSentryEvent({
      extra: {
        phone_cache: { "+12105550199": true },
        coord_cache: { "29.5215000": true },
        copy: 12105550199,
        coordCopy: 29.5215,
        ok: "safe",
      },
    });
    expect(sensitiveObjectKeyEvent.extra).toEqual({
      phone_cache: "[REDACTED]",
      coord_cache: "[REDACTED]",
      copy: "[REDACTED]",
      coordCopy: "[REDACTED]",
      ok: "safe",
    });

    // Coordinate strings collected from sensitive fields and query params must normalize trailing zeros
    const normalizedFieldCoordEvent = scrubSentryEvent({
      extra: {
        lat: "29.5215000",
        copy: 29.5215,
      },
      request: {
        query_string: { lng: "-98.5647000" },
      },
      breadcrumbs: [
        {
          data: {
            lngCopy: -98.5647,
          },
        },
      ],
    });
    expect(normalizedFieldCoordEvent.extra).toEqual({
      lat: "[REDACTED]",
      copy: "[REDACTED]",
    });
    expect(normalizedFieldCoordEvent.breadcrumbs?.[0]?.data).toEqual({
      lngCopy: "[REDACTED]",
    });

    // Valid sentry.segment.id with consecutive digits must be preserved on spans
    const segmentSpan = scrubSentrySpan({
      attributes: {
        "sentry.segment.id": "abcdef1234567abc",
        "url.full": "https://getsecondhome.com/?token=secret.token",
      },
    });
    expect(segmentSpan.attributes?.["sentry.segment.id"]).toBe("abcdef1234567abc");
    expect(segmentSpan.attributes?.["url.full"]).toBe(
      "https://getsecondhome.com/?token=%5BREDACTED%5D",
    );

    // Underscore and camelCase Cookie / Set-Cookie keys must extract individual cookie values in spans, logs, and headers
    const normalizedCookieSpan = scrubSentrySpan({
      attributes: {
        "http.response.header.set_cookie": "sid=opaque-span-cookie; Path=/; HttpOnly",
        copy: "opaque-span-cookie",
      },
    });
    expect(normalizedCookieSpan.attributes).toEqual({
      "http.response.header.set_cookie": "[REDACTED]",
      copy: "[REDACTED]",
    });
    const normalizedCookieLog = scrubSentryLog({
      message: "Header logged",
      attributes: {
        setCookie: "sid=opaque-log-cookie; Path=/; HttpOnly",
        copy: "opaque-log-cookie",
      },
    });
    expect(normalizedCookieLog.attributes).toEqual({
      setCookie: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Shared overflow state must propagate to scrubBreadcrumb for both empty and nonempty removed sets
    const emptyRemovedScoped = createScopedSentryScrubbers();
    const emptySharedTracker: {
      removed: Set<string>;
      wholeValueRedacted: boolean;
      collectionOverflowed?: boolean;
    } = {
      removed: new Set<string>(),
      wholeValueRedacted: false,
    };
    emptyRemovedScoped.scrubEvent({ message: '{"a":1' }, emptySharedTracker);
    expect(emptySharedTracker.collectionOverflowed).toBe(true);
    expect(emptySharedTracker.removed.size).toBe(0);
    expect(
      emptyRemovedScoped.scrubBreadcrumb({ message: "opaqueCredential" }, emptySharedTracker)
        .message,
    ).toBe("[REDACTED]");

    const nonemptyRemovedScoped = createScopedSentryScrubbers();
    const nonemptySharedTracker = {
      removed: new Set<string>(["otherSecret"]),
      wholeValueRedacted: false,
    };
    nonemptyRemovedScoped.scrubEvent(
      { message: '{"token":"[REDACTED]"opaqueCredential" }' },
      nonemptySharedTracker,
    );
    expect(
      nonemptyRemovedScoped.scrubBreadcrumb({ message: "opaqueCredential" }, nonemptySharedTracker)
        .message,
    ).toBe("[REDACTED]");

    // Embedded WKT coordinates in exact_current_geog must be collected and redacted from numeric copies
    const wktGeogEvent = scrubSentryEvent({
      extra: {
        exact_current_geog: "POINT(-98.5647 29.5215)",
        copy: [-98.5647, 29.5215],
        ok: "safe",
      },
    });
    expect(wktGeogEvent.extra).toEqual({
      exact_current_geog: "[REDACTED]",
      copy: ["[REDACTED]", "[REDACTED]"],
      ok: "safe",
    });

    // Low-precision WKT coordinates in exact_current_geog must also redact numeric copies
    const lowPrecisionWktEvent = scrubSentryEvent({
      extra: {
        exact_current_geog: "POINT(-98.5 29.5)",
        copy: [-98.5, 29.5],
        ok: "safe",
      },
    });
    expect(lowPrecisionWktEvent.extra).toEqual({
      exact_current_geog: "[REDACTED]",
      copy: ["[REDACTED]", "[REDACTED]"],
      ok: "safe",
    });

    // WebSocket URLs (ws:// / wss://) must scrub userinfo credentials and query secrets
    const wsBreadcrumb = scrubSentryBreadcrumb({
      message: "Connecting to wss://alice:wsSecretPass@example.test/socket?token=wsTokenSecret",
      data: {
        url: "wss://alice:wsSecretPass@example.test/socket?token=wsTokenSecret",
      },
    });
    expect(wsBreadcrumb.message).toBe(
      "Connecting to wss://example.test/socket?token=%5BREDACTED%5D",
    );
    expect(wsBreadcrumb.data?.url).toBe("wss://example.test/socket?token=%5BREDACTED%5D");

    // Underscore-separated Cookie / Set-Cookie keys in spans and logs must extract cookie values
    const underscoreCookieSpan = scrubSentrySpan({
      attributes: {
        http_request_header_cookie: "sid=opaque-underscore-cookie; theme=dark",
        copy: "opaque-underscore-cookie",
      },
    });
    expect(underscoreCookieSpan.attributes).toEqual({
      http_request_header_cookie: "[REDACTED]",
      copy: "[REDACTED]",
    });
    const underscoreSetCookieLog = scrubSentryLog({
      message: "Header logged",
      attributes: {
        http_response_header_set_cookie: "sid=opaque-underscore-setcookie; Path=/; HttpOnly",
        copy: "opaque-underscore-setcookie",
      },
    });
    expect(underscoreSetCookieLog.attributes).toEqual({
      http_response_header_set_cookie: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Lower-precision sensitive decimals must normalize numeric copies
    const lowPrecisionDecimalEvent = scrubSentryEvent({
      extra: {
        lat: "29.50",
        copy: 29.5,
      },
    });
    expect(lowPrecisionDecimalEvent.extra).toEqual({
      lat: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Quoted serialized JSON inside sensitive fields must unwrap and collect inner secrets
    const doubleSerializedJsonEvent = scrubSentryEvent({
      extra: {
        session: JSON.stringify(JSON.stringify({ id: "opaqueQuotedSecret" })),
        copy: "opaqueQuotedSecret",
        ok: "safe",
      },
    });
    expect(doubleSerializedJsonEvent.extra).toEqual({
      session: "[REDACTED]",
      copy: "[REDACTED]",
      ok: "safe",
    });

    // Secret discovery must happen on original text before preliminary replacement masks labels
    const labelMaskingEvent = scrubSentryEvent({
      message: 'password="Authorization"',
      exception: {
        values: [{ value: 'Authorization: "opaqueCredential"' }],
      },
    });
    expect(JSON.stringify(labelMaskingEvent)).not.toContain("opaqueCredential");

    // Free-text cookie headers must normalize camelCase, dotted, and underscore-separated names
    const freeTextCookieEvent = scrubSentryEvent({
      message:
        "setCookie: sid=opaqueCamelSession; pref=dark\nhttp_request_header_cookie: sid=opaqueUnderSession\nhttp.response.header.set_cookie: sid=opaqueDotSession; Path=/",
      extra: {
        copy1: "opaqueCamelSession",
        copy2: "opaqueUnderSession",
        copy3: "opaqueDotSession",
        ok: "safe",
      },
    });
    expect(freeTextCookieEvent.extra).toEqual({
      copy1: "[REDACTED]",
      copy2: "[REDACTED]",
      copy3: "[REDACTED]",
      ok: "safe",
    });

    // Direct scrubTelemetryTextWithUrls calls must perform two-pass correlation for late-discovered secrets
    expect(
      scrubTelemetryTextWithUrls('{"token":"alpha","copy":"alpha omega","password":"alpha omega"}'),
    ).toBe('{"token":"[REDACTED]","copy":"[REDACTED]","password":"[REDACTED]"}');

    // Dynamic suffixes on sentry.message.parameter.* must not bypass key scrubbing
    const spoofedParamKeyEvent = scrubSentryEvent({
      extra: {
        "sentry.message.parameter.+12105550199": "val",
        "sentry.message.parameter.0": "valid-index",
      },
    });
    expect(spoofedParamKeyEvent.extra).toEqual({
      "sentry.message.parameter.[PHONE_REDACTED]": "val",
      "sentry.message.parameter.0": "valid-index",
    });

    // Path-relative URLs without query parameters must scrub encoded phone numbers
    const pathRelativePhoneBreadcrumb = scrubSentryBreadcrumb({
      message: "Navigating to users/%31%32%31%30%35%35%35%30%31%39%39",
      data: {
        url: "users/%31%32%31%30%35%35%35%30%31%39%39",
        to: "/users/%31%32%31%30%35%35%35%30%31%39%39",
      },
    });
    expect(pathRelativePhoneBreadcrumb.message).toBe("Navigating to users/%5BPHONE_REDACTED%5D");
    expect(pathRelativePhoneBreadcrumb.data?.url).toBe("users/%5BPHONE_REDACTED%5D");
    expect(pathRelativePhoneBreadcrumb.data?.to).toBe("/users/%5BPHONE_REDACTED%5D");

    // Quoted serialized JSON in sensitive query params must collect inner secrets for correlation
    const quotedQueryScrubbers = createScopedSentryScrubbers();
    quotedQueryScrubbers.seedUrl(
      `/auth?session=${encodeURIComponent(JSON.stringify(JSON.stringify({ id: "opaqueQueryQuotedSecret" })))}`,
    );
    const quotedQueryEvent = quotedQueryScrubbers.scrubEvent({
      extra: {
        copy: "opaqueQueryQuotedSecret",
        ok: "safe",
      },
    });
    expect(quotedQueryEvent.extra).toEqual({
      copy: "[REDACTED]",
      ok: "safe",
    });

    // Lower-precision decimal object keys inside sensitive objects must normalize numeric copies
    const lowPrecisionCoordKeyEvent = scrubSentryEvent({
      extra: {
        coord_cache: { "29.50": true },
        copy: 29.5,
        ok: "safe",
      },
    });
    expect(lowPrecisionCoordKeyEvent.extra).toEqual({
      coord_cache: "[REDACTED]",
      copy: "[REDACTED]",
      ok: "safe",
    });

    // Bare query strings containing '/' in request.query_string and form-encoded request.data
    const bareQuerySlashEvent = scrubSentryEvent({
      request: {
        query_string: "token=opaque/credential&ok=safe",
        data: "token=opaque/credential2&ok=safe",
      },
      extra: {
        url: "api/map?token=secret.token",
      },
    });
    expect(bareQuerySlashEvent.request?.query_string).toBe("token=%5BREDACTED%5D&ok=safe");
    expect(bareQuerySlashEvent.request?.data).toBe("token=%5BREDACTED%5D&ok=safe");
    expect(bareQuerySlashEvent.extra?.url).toBe("api/map?token=%5BREDACTED%5D");

    // Single-quoted array-like values in sensitive fields and seedUrl must fail closed while keeping [map]
    const singleQuotedArrayFieldEvent = scrubSentryEvent({
      message: "[map] Tile failed",
      extra: {
        session: "['opaqueArraySecret']",
        copy: "opaqueArraySecret",
      },
    });
    expect(JSON.stringify(singleQuotedArrayFieldEvent)).not.toContain("opaqueArraySecret");
    expect(scrubTelemetryTextWithUrls("[map] Tile failed")).toBe("[map] Tile failed");

    const singleQuotedArraySeeded = createScopedSentryScrubbers();
    singleQuotedArraySeeded.seedUrl(`/auth?session=${encodeURIComponent("['opaqueArraySeed']")}`);
    expect(
      JSON.stringify(singleQuotedArraySeeded.scrubEvent({ extra: { copy: "opaqueArraySeed" } })),
    ).not.toContain("opaqueArraySeed");

    // Linear-time path check must not backtrack on repeated slash segments
    const slashStart = Date.now();
    expect(scrubUrlOrQueryString(`${"a/".repeat(200)}'`)).toBe(`${"a/".repeat(200)}'`);
    expect(Date.now() - slashStart).toBeLessThan(100);

    // Padded and plus-prefixed coordinate strings must normalize numeric copies
    const paddedCoordEvent = scrubSentryEvent({
      extra: {
        lat: " 29.50 ",
        lng: "+29.75",
        copy1: 29.5,
        copy2: 29.75,
      },
    });
    expect(paddedCoordEvent.extra).toEqual({
      lat: "[REDACTED]",
      lng: "[REDACTED]",
      copy1: "[REDACTED]",
      copy2: "[REDACTED]",
    });

    // Embedded URL regex must remain linear on 50k slash segments ending in %zz
    const longSlashStart = Date.now();
    const longSlashMsg = `Navigating ${"a/".repeat(50_000)}%zz`;
    expect(scrubSentryBreadcrumb({ message: longSlashMsg }).message).toBe(longSlashMsg);
    expect(Date.now() - longSlashStart).toBeLessThan(1000);

    // Correlation IDs matching a known secret must not be preserved
    const secretCorrelationIdEvent = scrubSentryEvent({
      extra: {
        token: "abcdef1234567890",
        trace_id: "abcdef1234567890",
        span_id: "1234567890abcdef",
      },
    });
    expect(secretCorrelationIdEvent.extra).toEqual({
      token: "[REDACTED]",
      trace_id: "[REDACTED]",
      span_id: "1234567890abcdef",
    });

    // Phone-number suffixes on sentry.message.parameter.* must not be exempted
    const phoneParamKeyLog = scrubSentryLog({
      message: "User action",
      attributes: {
        "sentry.message.parameter.12105550199": "safe",
        "sentry.message.parameter.0": "alice",
      },
    });
    expect(phoneParamKeyLog.attributes).toEqual({
      "sentry.message.parameter.[PHONE_REDACTED]": "safe",
      "sentry.message.parameter.0": "alice",
    });

    // Direct scrubSentryBreadcrumb must enforce collection budget before quadratic correlation
    const budgetSecrets = Array.from({ length: 5000 }, (_, i) => `budgetSecret_${i}_value`);
    const budgetStart = Date.now();
    const budgetBreadcrumb = scrubSentryBreadcrumb({
      message: budgetSecrets.slice(0, 200).join(" "),
      data: {
        session: budgetSecrets,
      },
    });
    expect(Date.now() - budgetStart).toBeLessThan(500);
    expect(budgetBreadcrumb.message).toBe("[REDACTED]");
    expect(budgetBreadcrumb.data).toEqual({ "[REDACTED]": "[REDACTED]" });

    // Merged seedUrl secrets (>2048 across multiple URLs) must enforce collection budget before correlation
    const mergedSeedScrubbers = createScopedSentryScrubbers();
    for (let u = 0; u < 8; u++) {
      const params = Array.from({ length: 300 }, (_, i) => `token_${u}_${i}=seed_${u}_${i}`).join(
        "&",
      );
      mergedSeedScrubbers.seedUrl(`https://getsecondhome.com/u${u}?${params}`);
    }
    const mergedStart = Date.now();
    const mergedEvent = mergedSeedScrubbers.scrubEvent({
      message: `Harmless ${"x".repeat(10_000)}`,
    });
    expect(Date.now() - mergedStart).toBeLessThan(500);
    expect(mergedEvent.message).toBe("[REDACTED]");

    // Standalone scrubTelemetryTextWithUrls must fail closed when collection overflows
    expect(scrubTelemetryTextWithUrls('Copy opaqueSecret Auth {"token":"opaqueSecret"')).toBe(
      "[REDACTED]",
    );

    // Plus-prefixed coordinate keys in sensitive objects must normalize numeric copies
    const plusCoordKeyEvent = scrubSentryEvent({
      extra: {
        coord_cache: { "+29.50": true },
        copy: 29.5,
      },
    });
    expect(plusCoordKeyEvent.extra).toEqual({
      coord_cache: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Standalone scrubUrlOrQueryString must fail closed on overflow (including query & fragment paths)
    const overflowUrlParams = Array.from({ length: 512 }, (_, i) => `token_${i}=val_${i}`).join(
      "&",
    );
    expect(
      scrubUrlOrQueryString(
        `https://getsecondhome.com/?${overflowUrlParams}&token_last=overflowCred&note=overflowCred`,
      ),
    ).toBe("[REDACTED]");
    expect(
      scrubUrlOrQueryString(`?${overflowUrlParams}&token_last=overflowCred&note=overflowCred`),
    ).toBe("[REDACTED]");
    expect(
      scrubUrlOrQueryString(`#${overflowUrlParams}&token_last=overflowCred&note=overflowCred`),
    ).toBe("[REDACTED]");

    // Breadcrumb ring must advance during overflow so clean breadcrumbs restore normal scrubbing
    const ringExpiryScrubbers = createScopedSentryScrubbers(2);
    expect(ringExpiryScrubbers.scrubBreadcrumb({ message: '{"a":1' }).message).toBe("[REDACTED]");
    expect(ringExpiryScrubbers.scrubBreadcrumb({ message: "clean 1" }).message).toBe("[REDACTED]");
    expect(ringExpiryScrubbers.scrubBreadcrumb({ message: "clean 2" }).message).toBe("[REDACTED]");
    expect(ringExpiryScrubbers.scrubBreadcrumb({ message: "clean 3" }).message).toBe("clean 3");
    expect(ringExpiryScrubbers.scrubEvent({ message: "clean event" }).message).toBe("clean event");

    // Preloaded retained secrets must not be renewed by unrelated breadcrumbs
    const nonRenewingScrubbers = createScopedSentryScrubbers(2);
    nonRenewingScrubbers.scrubBreadcrumb({ message: "token=secretAlpha" });
    nonRenewingScrubbers.scrubBreadcrumb({ message: "unrelated 1" });
    nonRenewingScrubbers.scrubBreadcrumb({ message: "unrelated 2" });
    expect(nonRenewingScrubbers.scrubEvent({ extra: { note: "secretAlpha" } }).extra).toEqual({
      note: "secretAlpha",
    });

    // Single-quoted and double-quoted keys in non-JSON text must be scrubbed
    const quotedKeyTextEvent = scrubSentryEvent({
      message: `{ Accept: '*/*', 'x-api-key': 'opaqueApiSecret', "token": "opaqueTokSecret" }`,
      extra: {
        copy1: "opaqueApiSecret",
        copy2: "opaqueTokSecret",
      },
    });
    expect(quotedKeyTextEvent.message).toBe(
      `{ Accept: '*/*', 'x-api-key': [REDACTED], "token": [REDACTED] }`,
    );
    expect(quotedKeyTextEvent.extra).toEqual({
      copy1: "[REDACTED]",
      copy2: "[REDACTED]",
    });

    // apikey headers and query params must be redacted
    const apiKeyEvent = scrubSentryEvent({
      request: {
        url: "https://example.supabase.co/rest/v1/users?apikey=opaqueSbKey",
        headers: { apikey: "opaqueSbHeaderKey" },
      },
    });
    expect(apiKeyEvent.request?.url).toBe(
      "https://example.supabase.co/rest/v1/users?apikey=%5BREDACTED%5D",
    );
    expect(apiKeyEvent.request?.headers).toEqual({ apikey: "[REDACTED]" });

    // Non-HTTP authority-based schemes must remove userinfo credentials
    expect(scrubUrlOrQueryString("postgres://app:dbSecretPass@db.example/dbname")).toBe(
      "postgres://db.example/dbname",
    );
    expect(
      scrubTelemetryTextWithUrls("Failed connecting postgres://app:dbSecretPass@db.example/dbname"),
    ).toBe("Failed connecting postgres://db.example/dbname");

    // Seeded URL overflow must expire after maxTrackedBreadcrumbs breadcrumbs unless renewed
    const seedExpiryScrubbers = createScopedSentryScrubbers(2);
    seedExpiryScrubbers.seedUrl("/map?q=%7B%22a%22%3A1");
    expect(seedExpiryScrubbers.scrubEvent({ message: "during window" }).message).toBe("[REDACTED]");
    seedExpiryScrubbers.scrubBreadcrumb({ message: "clean 1" });
    seedExpiryScrubbers.scrubBreadcrumb({ message: "clean 2" });
    expect(seedExpiryScrubbers.scrubEvent({ message: "after window" }).message).toBe(
      "after window",
    );
    // Reseeding an expired malformed URL must restore fail-closed overflow protection
    seedExpiryScrubbers.seedUrl("/map?q=%7B%22a%22%3A1");
    expect(seedExpiryScrubbers.scrubEvent({ message: "after reseed" }).message).toBe("[REDACTED]");

    // Exponent-form coordinate values must normalize and redact numeric copies
    const expCoordEvent = scrubSentryEvent({
      extra: {
        lat: "2.95215e1",
        copy: 29.5215,
      },
    });
    expect(expCoordEvent.extra).toEqual({
      lat: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Shared byte accounting across event message and logentry must trigger overflow past 65,536 bytes
    const largeTokenA = "A".repeat(40000);
    const largeTokenB = "B".repeat(40000);
    const overflowLogEntryEvent = scrubSentryEvent({
      message: `token=${largeTokenA}`,
      logentry: {
        message: `secret=${largeTokenB}`,
      },
      extra: { safe: "keep-if-not-overflowed" },
    });
    expect(overflowLogEntryEvent.message).toBe("[REDACTED]");
    expect(overflowLogEntryEvent.extra).toEqual({ "[REDACTED]": "[REDACTED]" });

    // Incoming breadcrumb during active retention overflow must still record its secrets
    const overflowWindowScrubbers = createScopedSentryScrubbers(2);
    overflowWindowScrubbers.scrubBreadcrumb({ message: '{"a":1' });
    overflowWindowScrubbers.scrubBreadcrumb({
      data: { token: "retainedDuringOverflowToken" },
    });
    overflowWindowScrubbers.scrubBreadcrumb({ message: "clean step" });
    const postOverflowEvent = overflowWindowScrubbers.scrubEvent({
      extra: { copy: "retainedDuringOverflowToken" },
    });
    expect(postOverflowEvent.extra).toEqual({ copy: "[REDACTED]" });

    // >512 preloaded retained secrets must not trigger false per-operation overflow on new breadcrumbs
    const seededTokens1 = Array.from({ length: 300 }, (_, i) => `token_a_${i}=seedValA${i}`).join(
      "&",
    );
    const seededTokens2 = Array.from({ length: 300 }, (_, i) => `token_b_${i}=seedValB${i}`).join(
      "&",
    );
    const largeRetainedScrubbers = createScopedSentryScrubbers(5);
    largeRetainedScrubbers.seedUrl(`https://api.example.test/a?${seededTokens1}`);
    largeRetainedScrubbers.seedUrl(`https://api.example.test/b?${seededTokens2}`);
    const seededVerifyEvent = largeRetainedScrubbers.scrubEvent({
      extra: { a: "seedValA0", b: "seedValB0" },
    });
    expect(seededVerifyEvent.extra).toEqual({ a: "[REDACTED]", b: "[REDACTED]" });
    const newSecretBc = largeRetainedScrubbers.scrubBreadcrumb({
      message: "Failed Bearer newestCredential",
    });
    expect(newSecretBc.message).toBe("Failed Bearer [REDACTED]");
    const cleanFollowUp = largeRetainedScrubbers.scrubEvent({
      message: "Normal diagnostic event",
      extra: { leaked: "newestCredential" },
    });
    expect(cleanFollowUp.message).toBe("Normal diagnostic event");
    expect(cleanFollowUp.extra).toEqual({ leaked: "[REDACTED]" });

    // Double-quoted secret values with JSON escapes (\n, \uXXXX) must decode before correlation
    const escapedSecretEvent = scrubSentryEvent({
      message: 'password="line1\\nline2\\u0041"',
      extra: { copy: "line1\nline2A" },
    });
    expect(escapedSecretEvent.message).toBe("password=[REDACTED]");
    expect(escapedSecretEvent.extra).toEqual({ copy: "[REDACTED]" });

    // Expired seeded URL secrets must stop redacting after maxTrackedBreadcrumbs breadcrumbs
    const expiredSeedSecretScrubbers = createScopedSentryScrubbers(2);
    expiredSeedSecretScrubbers.seedUrl("/login?token=expiredSeedSecretAlpha");
    expect(
      expiredSeedSecretScrubbers.scrubEvent({ extra: { copy: "expiredSeedSecretAlpha" } }).extra,
    ).toEqual({ copy: "[REDACTED]" });
    expiredSeedSecretScrubbers.scrubBreadcrumb({ message: "step 1" });
    expiredSeedSecretScrubbers.scrubBreadcrumb({ message: "step 2" });
    expect(
      expiredSeedSecretScrubbers.scrubEvent({ extra: { copy: "expiredSeedSecretAlpha" } }).extra,
    ).toEqual({ copy: "expiredSeedSecretAlpha" });

    // Depth-truncated context must mark incomplete secret collection so correlated copies fail closed
    const truncatedContextEvent = scrubSentryEvent({
      extra: {
        a: { b: { c: { d: { token: "deepContextSecret" } } } },
        copy: "deepContextSecret",
      },
    });
    expect(truncatedContextEvent.extra).toEqual({ "[REDACTED]": "[REDACTED]" });

    // scrubTelemetryTextWithUrls must retain non-URL key/value credential & email redaction
    expect(scrubTelemetryTextWithUrls("email=alice@example.com token=example-secret")).toBe(
      "email=[REDACTED] token=[REDACTED]",
    );

    // Deeply quoted credential assignment (>8 layers) must trigger overflow fail-closed redaction
    let deeplyQuoted = "deepNineLayerSecret";
    for (let i = 0; i < 9; i++) {
      deeplyQuoted = JSON.stringify(deeplyQuoted);
    }
    const deeplyQuotedEvent = scrubSentryEvent({
      message: `password=${deeplyQuoted}`,
      extra: { copy: "deepNineLayerSecret" },
    });
    expect(deeplyQuotedEvent.extra).toEqual({ "[REDACTED]": "[REDACTED]" });

    // Complete parameter-based Authorization values (e.g. AWS SigV4) must redact all parameters
    const sigV4Event = scrubSentryEvent({
      message:
        "Authorization: AWS4-HMAC-SHA256 Credential=opaqueAccessKey, SignedHeaders=host, Signature=opaqueSignature",
      extra: {
        keyCopy: "opaqueAccessKey",
        sigCopy: "opaqueSignature",
      },
    });
    expect(sigV4Event.message).toBe("Authorization: [REDACTED]");
    expect(sigV4Event.extra).toEqual({
      keyCopy: "[REDACTED]",
      sigCopy: "[REDACTED]",
    });
    expect(scrubTelemetryTextWithUrls("Authorization: Bearer tok123, failed at step 2")).toBe(
      "Authorization: [REDACTED], failed at step 2",
    );

    // Structured Authorization / Proxy-Authorization headers (including array & dotted attrs) must collect SigV4 params
    const structuredSigV4Event = scrubSentryEvent({
      request: {
        headers: {
          Authorization:
            "AWS4-HMAC-SHA256 Credential=structuredAccessKey, SignedHeaders=host, Signature=structuredSig",
          "Proxy-Authorization": [
            "AWS4-HMAC-SHA256 Credential=proxyAccessKey, SignedHeaders=host, Signature=proxySig",
          ],
        },
      },
      extra: {
        keyCopy: "structuredAccessKey",
        sigCopy: "structuredSig",
        proxyKeyCopy: "proxyAccessKey",
        proxySigCopy: "proxySig",
        "http.request.header.authorization":
          "AWS4-HMAC-SHA256 Credential=attrAccessKey, SignedHeaders=host, Signature=attrSig",
        attrSigCopy: "attrSig",
      },
    });
    expect(structuredSigV4Event.request?.headers).toEqual({
      Authorization: "[REDACTED]",
      "Proxy-Authorization": "[REDACTED]",
    });
    expect(structuredSigV4Event.extra).toEqual({
      keyCopy: "[REDACTED]",
      sigCopy: "[REDACTED]",
      proxyKeyCopy: "[REDACTED]",
      proxySigCopy: "[REDACTED]",
      "http.request.header.authorization": "[REDACTED]",
      attrSigCopy: "[REDACTED]",
    });

    // Signed and padded integer coordinates must normalize for numeric correlation
    expect(scrubSentryEvent({ extra: { lat: " 29 ", copy: 29 } }).extra).toEqual({
      lat: "[REDACTED]",
      copy: "[REDACTED]",
    });
    expect(scrubSentryEvent({ extra: { lat: "+29", copy: 29 } }).extra).toEqual({
      lat: "[REDACTED]",
      copy: "[REDACTED]",
    });

    // Evicting an unexpired URL seed (>32 seeds) must preserve fail-closed protection until expiry
    const evictionScrubbers = createScopedSentryScrubbers(2);
    evictionScrubbers.scrubBreadcrumb({ message: "credentialAlpha" });
    evictionScrubbers.seedUrl("/login?token=credentialAlpha");
    for (let i = 0; i < 32; i++) {
      evictionScrubbers.seedUrl(`/login?token=evictSeed${i}`);
    }
    expect(evictionScrubbers.scrubEvent({ message: "during evicted window" }).message).toBe(
      "[REDACTED]",
    );
    evictionScrubbers.scrubBreadcrumb({ message: "clean 1" });
    evictionScrubbers.scrubBreadcrumb({ message: "clean 2" });
    expect(evictionScrubbers.scrubEvent({ message: "after evicted window" }).message).toBe(
      "after evicted window",
    );

    // Free-text dotted Authorization header name must scrub full SigV4 value and extract params
    const dottedFreeTextSigV4 = scrubSentryEvent({
      message:
        "http.request.header.authorization: AWS4-HMAC-SHA256 Credential=dottedAccessKey, SignedHeaders=host, Signature=dottedSig",
      extra: {
        keyCopy: "dottedAccessKey",
        sigCopy: "dottedSig",
      },
    });
    expect(dottedFreeTextSigV4.message).toBe("http.request.header.authorization: [REDACTED]");
    expect(dottedFreeTextSigV4.extra).toEqual({
      keyCopy: "[REDACTED]",
      sigCopy: "[REDACTED]",
    });

    // Template-absent multi-word sensitive parameters must collect the complete parameter value without broadening short-secret matching
    const templateAbsentLog = scrubSentryLog({
      message: "password=red blue green note=abc-user",
      attributes: {
        "sentry.message.parameter.0": "red blue green",
        safe: "abc-user",
      },
    });
    expect(templateAbsentLog.message).toBe("password=[REDACTED] note=abc-user");
    expect(templateAbsentLog.attributes).toEqual({
      "sentry.message.parameter.0": "[REDACTED]",
      safe: "abc-user",
    });

    const templateAbsentBc = scrubSentryBreadcrumb({
      message: "password=red blue green",
      data: {
        arguments: ["red blue green", "abc-user"],
      },
    });
    expect(templateAbsentBc.message).toBe("password=[REDACTED]");
    expect(templateAbsentBc.data?.arguments).toEqual(["[REDACTED]", "abc-user"]);

    const templateAbsentEvent = scrubSentryEvent({
      logentry: {
        message: "password=red blue green",
        params: ["red blue green", "abc-user"],
      },
    });
    expect(templateAbsentEvent.logentry?.message).toBe("password=[REDACTED]");
    expect(templateAbsentEvent.logentry?.params).toEqual(["[REDACTED]", "abc-user"]);

    // Dotted phone numbers must collect normalized digits before coordinate replacement runs
    const dottedPhoneEvent = scrubSentryEvent({
      message: "Call +1.210.555.0199",
      extra: { copy: 12105550199 },
    });
    expect(dottedPhoneEvent.extra).toEqual({ copy: "[REDACTED]" });

    // Long alphabetic prefix before // must scan linearly without quadratic backtracking
    const longInvalidSchemePrefix = `${"a".repeat(100000)}//`;
    const startedAt = Date.now();
    expect(scrubTelemetryTextWithUrls(longInvalidSchemePrefix)).toBe(longInvalidSchemePrefix);
    expect(Date.now() - startedAt).toBeLessThan(1000);

    // URL query string, tuple-form, and object-form query_string must extract Authorization SigV4 params
    const sigV4HeaderVal =
      "AWS4-HMAC-SHA256 Credential=querySigV4Key, SignedHeaders=host, Signature=querySigV4Sig";
    const urlQuerySigV4 = scrubSentryEvent({
      request: {
        url: `https://api.example.test/items?authorization=${encodeURIComponent(sigV4HeaderVal)}&page=2`,
      },
      extra: { copy: "querySigV4Sig", page: "2" },
    });
    expect(urlQuerySigV4.extra).toEqual({ copy: "[REDACTED]", page: "2" });

    const tupleQuerySigV4 = scrubSentryEvent({
      request: {
        query_string: [
          ["authorization", sigV4HeaderVal],
          ["filter", "recent"],
        ],
      },
      extra: { copy: "querySigV4Sig", filter: "recent" },
    });
    expect(tupleQuerySigV4.request?.query_string).toEqual([
      ["authorization", "[REDACTED]"],
      ["filter", "recent"],
    ]);
    expect(tupleQuerySigV4.extra).toEqual({ copy: "[REDACTED]", filter: "recent" });

    const objectQuerySigV4 = scrubSentryEvent({
      request: {
        query_string: {
          authorization: sigV4HeaderVal,
          filter: "recent",
        },
      },
      extra: { copy: "querySigV4Sig", filter: "recent" },
    });
    expect(objectQuerySigV4.request?.query_string).toEqual({
      authorization: "[REDACTED]",
      filter: "recent",
    });
    expect(objectQuerySigV4.extra).toEqual({ copy: "[REDACTED]", filter: "recent" });

    // Quoted keys in template placeholders must mark sensitive params in events, breadcrumbs, and logs
    const quotedTemplateEvent = scrubSentryEvent({
      logentry: {
        message: '"token": %o',
        params: [{ value: "opaqueQuotedParamSecret" }],
      },
    });
    expect(quotedTemplateEvent.logentry?.params).toEqual(["[REDACTED]"]);

    const quotedTemplateBc = scrubSentryBreadcrumb({
      message: '"token": %o',
      data: {
        arguments: ['"token": %o', { value: "opaqueQuotedBcSecret" }],
      },
    });
    expect(quotedTemplateBc.data?.arguments).toEqual(['"token": [REDACTED]', "[REDACTED]"]);

    const quotedTemplateLog = scrubSentryLog({
      message: '"token": opaqueQuotedLogSecret',
      attributes: {
        "sentry.message.template": '"token": %s',
        "sentry.message.parameter.0": "opaqueQuotedLogSecret",
      },
    });
    expect(quotedTemplateLog.attributes?.["sentry.message.parameter.0"]).toBe("[REDACTED]");

    // Matching a retained secret during an active overflow window must renew its retention
    const renewDuringOverflow = createScopedSentryScrubbers(2);
    renewDuringOverflow.scrubBreadcrumb({ data: { token: "secretAlpha" } });
    renewDuringOverflow.scrubBreadcrumb({ message: '{"a":1' });
    renewDuringOverflow.scrubBreadcrumb({ message: "secretAlpha" });
    renewDuringOverflow.scrubBreadcrumb({ message: "harmless breadcrumb" });
    const renewedFollowUp = renewDuringOverflow.scrubEvent({
      extra: { copy: "secretAlpha" },
    });
    expect(renewedFollowUp.extra).toEqual({ copy: "[REDACTED]" });

    // 100 normal map coordinate breadcrumbs must not trigger false 512-secret overflow
    const mapUsageScrubbers = createScopedSentryScrubbers(100);
    for (let i = 0; i < 100; i++) {
      const d = (29.100001 + i * 0.001).toFixed(6);
      mapUsageScrubbers.scrubBreadcrumb({
        data: { url: `https://api.example.test/map?lat=${d}&lng=-98.${500001 + i}` },
      });
    }
    expect(mapUsageScrubbers.scrubEvent({ message: "Normal map error" }).message).toBe(
      "Normal map error",
    );
  });
});
