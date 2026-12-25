import { describe, expect, it } from "vitest";
import {
  AUTH_NONCE_TTL_SECONDS,
  BlurredPreviewRequestSchema,
  CONNECTION_RATE_LIMIT_NEW_ACCOUNT,
  CONNECTION_RATE_LIMIT_VERIFIED_LOCAL,
  CreateHouseholdRequestSchema,
  GpsHeartbeatRequestSchema,
  HOUSEHOLD_JOIN_MAX_DISTANCE_METERS,
  JoinHouseholdRequestSchema,
  MAP_QUERY_AUTH_RATE_LIMIT,
  MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS,
  MAP_QUERY_WEB_ANON_RATE_LIMIT,
  MapQueryRequestSchema,
  ReportUserRequestSchema,
  RespondConnectionRequestSchema,
  SMS_OTP_RATE_LIMIT_PER_DEVICE,
  SMS_OTP_RATE_LIMIT_PER_PHONE,
  SMS_OTP_RATE_LIMIT_WINDOW_SECONDS,
  SendConnectionRequestSchema,
  SendSmsOtpRequestSchema,
  VOUCH_UNLOCK_HOURS,
  WaitlistSignupRequestSchema,
  WebH3DensityQuerySchema,
  canonicalizeAttestationPayload,
  clampMapQueryRadii,
  countDecimalPlaces,
  detectCoordinatePrecisionAnomaly,
  evaluateImpossibleTravel,
  getOutboundConnectionLimit,
  getVouchEligibility,
  getEligibleVouchCandidates,
  isEligibleForVouch,
  isWithinHouseholdJoinProximity,
  isWithinHometownVisitRadius,
  isWithinVerifiedLocalRadius,
  normalizeWaitlistContact,
} from "./edgeSecurity";
import { MAX_CURRENT_RADIUS_METERS, MAX_HOMETOWN_RADIUS_METERS } from "./enums";

const VALID_ATTESTATION = {
  platform: "ios" as const,
  nonce: "0123456789abcdef0123456789abcdef",
  token: "base64-attestation-token",
  keyId: "key-1",
  payloadHash: "a".repeat(64),
};

describe("edgeSecurity schemas", () => {
  it("validates create-household payloads and applies defaults", () => {
    const parsed = CreateHouseholdRequestSchema.parse({
      attestation: VALID_ATTESTATION,
      gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 12, mocked: false },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
      lifeStage: "family_young_kids",
    });
    expect(parsed.interests).toEqual([]);
    expect(parsed.whatsappAlertsOptIn).toBe(false);
  });

  it("rejects non-https avatarUrl in create-household and join-household", () => {
    expect(
      CreateHouseholdRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
        hometownLocationId: "vadodara-alkapuri",
        firstName: "Aarav",
        avatarUrl: "http://example.com/avatar.png",
      }).success,
    ).toBe(false);

    expect(
      JoinHouseholdRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
        inviteCode: "abc123def456",
        hometownLocationId: "surat-vesu",
        firstName: "Diya",
      }).success,
    ).toBe(true);

    expect(
      CreateHouseholdRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
        hometownLocationId: "vadodara-alkapuri",
        firstName: "wa.me/12105550199",
      }).success,
    ).toBe(false);

    expect(
      CreateHouseholdRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
        hometownLocationId: "vadodara-alkapuri",
        firstName: "Aarav",
        displayLabel: "Patel +1 (210) 555-0199",
      }).success,
    ).toBe(false);

    expect(
      JoinHouseholdRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
        inviteCode: "abc123def456",
        hometownLocationId: "surat-vesu",
        firstName: "Diya",
        interests: ["https://evil.example"],
      }).success,
    ).toBe(false);

    expect(
      JoinHouseholdRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
        inviteCode: "abc123def456",
        hometownLocationId: "surat-vesu",
        firstName: "210-555-0199",
      }).success,
    ).toBe(false);
  });

  it("enforces icebreaker URL/phone guardrails in SendConnectionRequestSchema", () => {
    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        icebreakerText: "Kem cho! Live near Medical Center too.",
      }).success,
    ).toBe(true);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        icebreakerText: "Ping me at https://evil.example/phish",
      }).success,
    ).toBe(false);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        icebreakerText: "Call me on +1 (210) 555-1234",
      }).success,
    ).toBe(false);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        icebreakerText: "   ",
      }).success,
    ).toBe(false);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        relationshipType: "known_friend",
      }).success,
    ).toBe(true);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        relationshipType: "known_friend",
        icebreakerText: "   ",
      }).success,
    ).toBe(true);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        relationshipType: "known_friend",
        icebreakerText: "From Garba night!",
      }).success,
    ).toBe(true);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        relationshipType: "known_friend",
        icebreakerText: "https://evil.example/phish",
      }).success,
    ).toBe(false);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        relationshipType: "known_friend",
        icebreakerText: "Text 210-555-0199",
      }).success,
    ).toBe(false);

    expect(
      SendConnectionRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        recipientId: "550e8400-e29b-41d4-a716-446655440000",
        relationshipType: "known_friend",
        icebreakerText: " ".repeat(1001),
      }).success,
    ).toBe(false);
  });
});

describe("anti-spoofing & rate-limit helpers", () => {
  it("counts decimal places accurately", () => {
    expect(countDecimalPlaces(29)).toBe(0);
    expect(countDecimalPlaces(29.51)).toBe(2);
    expect(countDecimalPlaces(29.5124)).toBe(4);
    expect(countDecimalPlaces(1e-5)).toBe(5);
  });

  it("flags integer/coarse coordinates and missing or huge accuracyMeters", () => {
    expect(
      detectCoordinatePrecisionAnomaly({ lat: 29.5124, lng: -98.5742, accuracyMeters: 15 }),
    ).toEqual({ anomalous: false, reasons: [] });

    expect(
      detectCoordinatePrecisionAnomaly({ lat: 29, lng: -98.5742, accuracyMeters: 15 }),
    ).toEqual({ anomalous: true, reasons: ["low_lat_precision"] });

    expect(detectCoordinatePrecisionAnomaly({ lat: 29.5124, lng: -98.5742 })).toEqual({
      anomalous: true,
      reasons: ["invalid_or_missing_accuracy"],
    });

    expect(
      detectCoordinatePrecisionAnomaly({ lat: 29.5124, lng: -98.5742, accuracyMeters: 8_000 }),
    ).toEqual({ anomalous: true, reasons: ["invalid_or_missing_accuracy"] });
  });

  it("detects impossible travel (> 600 mph) and allows normal driving speed", () => {
    const baseMs = 1_700_000_000_000;
    // San Antonio to Austin (~75 miles) in 90 minutes = ~50 mph (ok)
    const normal = evaluateImpossibleTravel(
      { lat: 29.5124, lng: -98.5742, timestampMs: baseMs },
      { lat: 30.2672, lng: -97.7431, timestampMs: baseMs + 90 * 60_000 },
    );
    expect(normal.impossible).toBe(false);

    // Ahmedabad to San Antonio (~8,500 miles) in 5 minutes (impossible)
    const teleport = evaluateImpossibleTravel(
      { lat: 23.0225, lng: 72.5714, timestampMs: baseMs },
      { lat: 29.5124, lng: -98.5742, timestampMs: baseMs + 5 * 60_000 },
    );
    expect(teleport.impossible).toBe(true);
    expect(teleport.speedMph).toBeGreaterThan(600);
  });

  it("checks 25-mile household join proximity", () => {
    const householdExact = { lat: 29.5124, lng: -98.5742 };
    const nearby = isWithinHouseholdJoinProximity({ lat: 29.6472, lng: -98.4864 }, householdExact);
    expect(nearby.withinProximity).toBe(true);
    expect(nearby.distanceMeters).toBeLessThan(HOUSEHOLD_JOIN_MAX_DISTANCE_METERS);

    const austin = isWithinHouseholdJoinProximity({ lat: 30.2672, lng: -97.7431 }, householdExact);
    expect(austin.withinProximity).toBe(false);
    expect(austin.distanceMeters).toBeGreaterThan(HOUSEHOLD_JOIN_MAX_DISTANCE_METERS);
  });

  it("returns 10/24h for new accounts and 25/24h for Verified Local", () => {
    expect(AUTH_NONCE_TTL_SECONDS).toBe(60);
    expect(getOutboundConnectionLimit({ isVerifiedLocal: false })).toBe(
      CONNECTION_RATE_LIMIT_NEW_ACCOUNT,
    );
    expect(getOutboundConnectionLimit({ isVerifiedLocal: true })).toBe(
      CONNECTION_RATE_LIMIT_VERIFIED_LOCAL,
    );
  });

  it("canonicalizes nested payloads deterministically regardless of key order", () => {
    const a = canonicalizeAttestationPayload({
      b: 2,
      a: { d: 4, c: 3, omitted: undefined },
      arr: [{ y: 1, x: 2 }],
    });
    const b = canonicalizeAttestationPayload({
      arr: [{ x: 2, y: 1 }],
      a: { c: 3, d: 4 },
      b: 2,
    });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"c":3,"d":4},"arr":[{"x":2,"y":1}],"b":2}');
  });

  it("validates MapQueryRequestSchema, WebH3DensityQuerySchema, and SendSmsOtpRequestSchema", () => {
    expect(MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS).toBe(60);
    expect(MAP_QUERY_AUTH_RATE_LIMIT).toBe(30);
    expect(MAP_QUERY_WEB_ANON_RATE_LIMIT).toBe(10);
    expect(SMS_OTP_RATE_LIMIT_WINDOW_SECONDS).toBe(3_600);
    expect(SMS_OTP_RATE_LIMIT_PER_PHONE).toBe(3);
    expect(SMS_OTP_RATE_LIMIT_PER_DEVICE).toBe(3);

    expect(
      MapQueryRequestSchema.safeParse({
        currentLng: -98.5742,
        currentLat: 29.5124,
        currentRadiusMeters: 16_093,
        hometownLng: 72.5714,
        hometownLat: 23.0225,
        hometownRadiusMeters: 24_140,
      }).success,
    ).toBe(true);

    // All-Gujarat mode allows null hometownRadiusMeters without hometown coords
    expect(
      MapQueryRequestSchema.safeParse({
        currentLng: -98.5742,
        currentLat: 29.5124,
        currentRadiusMeters: 16_093,
        hometownRadiusMeters: null,
      }).success,
    ).toBe(true);

    // Rejects hometownRadiusMeters when hometown coords are missing
    expect(
      MapQueryRequestSchema.safeParse({
        currentLng: -98.5742,
        currentLat: 29.5124,
        currentRadiusMeters: 16_093,
        hometownRadiusMeters: 24_140,
      }).success,
    ).toBe(false);

    expect(WebH3DensityQuerySchema.safeParse({ district: "Ahmedabad" }).success).toBe(true);
    expect(WebH3DensityQuerySchema.safeParse({ district: "   " }).success).toBe(false);

    expect(
      SendSmsOtpRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        phone: "+12105550199",
      }).success,
    ).toBe(true);

    expect(
      SendSmsOtpRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        phone: "2105550199",
      }).success,
    ).toBe(false);
  });

  it("clamps map query radii to 25 mi current and 50 mi hometown ceilings", () => {
    expect(
      clampMapQueryRadii({ currentRadiusMeters: 100_000, hometownRadiusMeters: 200_000 }),
    ).toEqual({
      currentRadiusMeters: MAX_CURRENT_RADIUS_METERS,
      hometownRadiusMeters: MAX_HOMETOWN_RADIUS_METERS,
    });

    expect(clampMapQueryRadii({ currentRadiusMeters: -50, hometownRadiusMeters: null })).toEqual({
      currentRadiusMeters: 0,
      hometownRadiusMeters: null,
    });
  });

  it("validates Step 3.3 blurred-preview, heartbeat, waitlist, respond, and report schemas", () => {
    const preview = BlurredPreviewRequestSchema.parse({
      currentLat: 29.5124,
      currentLng: -98.5742,
      hometownLocationId: "vadodara-alkapuri",
    });
    expect(preview.currentRadiusMeters).toBe(16_093.44);

    expect(
      BlurredPreviewRequestSchema.safeParse({
        currentLat: 29.5124,
        currentLng: -98.5742,
        hometownRadiusMeters: 24_140,
      }).success,
    ).toBe(false);

    expect(
      GpsHeartbeatRequestSchema.safeParse({
        attestation: VALID_ATTESTATION,
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
      }).success,
    ).toBe(true);

    const waitlist = WaitlistSignupRequestSchema.parse({
      metro: "Austin, TX",
      contact: "User@Example.COM",
    });
    expect(waitlist.source).toBe("mobile");

    expect(
      WaitlistSignupRequestSchema.safeParse({
        metro: "Other",
        contact: "user@example.com",
      }).success,
    ).toBe(false);

    expect(
      RespondConnectionRequestSchema.safeParse({
        connectionId: "550e8400-e29b-41d4-a716-446655440000",
        action: "accept",
      }).success,
    ).toBe(true);

    expect(
      ReportUserRequestSchema.safeParse({
        reportedUserId: "550e8400-e29b-41d4-a716-446655440000",
        reasonCode: "fake_location",
        details: "GPS jumped across continents",
      }).success,
    ).toBe(true);
  });

  it("evaluates 48h vouch eligibility, trust radii, and waitlist contact normalization", () => {
    const acceptedAt = 1_700_000_000_000;
    const fortyEightHoursMs = VOUCH_UNLOCK_HOURS * 3_600 * 1000;
    expect(isEligibleForVouch(acceptedAt, acceptedAt + fortyEightHoursMs - 1)).toBe(false);
    expect(isEligibleForVouch(acceptedAt, acceptedAt + fortyEightHoursMs)).toBe(true);

    expect(
      isWithinVerifiedLocalRadius({ lat: 29.5124, lng: -98.5742 }, { lat: 29.53, lng: -98.58 })
        .withinRadius,
    ).toBe(true);
    expect(
      isWithinVerifiedLocalRadius({ lat: 29.5124, lng: -98.5742 }, { lat: 29.85, lng: -98.5742 })
        .withinRadius,
    ).toBe(false);

    expect(
      isWithinHometownVisitRadius({ lat: 22.3072, lng: 73.1812 }, { lat: 22.31, lng: 73.17 })
        .withinRadius,
    ).toBe(true);
    expect(
      isWithinHometownVisitRadius({ lat: 29.5124, lng: -98.5742 }, { lat: 22.3072, lng: 73.1812 })
        .withinRadius,
    ).toBe(false);

    expect(normalizeWaitlistContact("  User@Example.COM ")).toBe("user@example.com");
    expect(normalizeWaitlistContact(" +12105550199 ")).toBe("+12105550199");
    expect(normalizeWaitlistContact("+1 (210) 555-0100")).toBe("+12105550100");
    expect(normalizeWaitlistContact("(210) 555-0100")).toBe("+12105550100");
  });

  it("builds attestation challenge input and encodes hex digests to base64url", async () => {
    const { buildAttestationChallengeInput, hexToBase64Url } = await import("./edgeSecurity");
    expect(buildAttestationChallengeInput("abc123", "AABBCC")).toBe("abc123:aabbcc");
    // SHA-256 of "" = e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
    // -> base64url: 47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU
    expect(hexToBase64Url("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")).toBe(
      "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU",
    );
    expect(() => hexToBase64Url("abc")).toThrow();
  });

  it("computes vouch eligibility countdown and filters proactive vouch candidates", () => {
    const acceptedIso = "2026-12-01T12:00:00.000Z";
    const acceptedMs = Date.parse(acceptedIso);
    const fortyEightHoursMs = VOUCH_UNLOCK_HOURS * 3_600 * 1000;

    expect(getVouchEligibility(null, acceptedMs)).toEqual({
      eligible: false,
      remainingMs: fortyEightHoursMs,
      remainingHours: 48,
    });
    expect(getVouchEligibility("not-a-date", acceptedMs)).toEqual({
      eligible: false,
      remainingMs: fortyEightHoursMs,
      remainingHours: 48,
    });

    // 90 minutes before 48h unlock -> 2 hours remaining (ceil)
    expect(getVouchEligibility(acceptedIso, acceptedMs + fortyEightHoursMs - 90 * 60_000)).toEqual({
      eligible: false,
      remainingMs: 90 * 60_000,
      remainingHours: 2,
    });

    // Exact 48h unlock
    expect(getVouchEligibility(acceptedIso, acceptedMs + fortyEightHoursMs)).toEqual({
      eligible: true,
      remainingMs: 0,
      remainingHours: 0,
    });

    const nowMs = acceptedMs + fortyEightHoursMs + 60_000;
    const candidates = getEligibleVouchCandidates(
      [
        { counterpartUserId: "u-pending", status: "pending", respondedAt: null },
        {
          counterpartUserId: "u-too-soon",
          status: "accepted",
          respondedAt: new Date(acceptedMs + 2 * 3_600 * 1000).toISOString(),
        },
        {
          counterpartUserId: "u-already-vouched",
          status: "accepted",
          respondedAt: acceptedIso,
        },
        {
          counterpartUserId: "u-dismissed",
          status: "accepted",
          respondedAt: acceptedIso,
        },
        {
          counterpartUserId: "u-newer",
          status: "accepted",
          respondedAt: new Date(acceptedMs + 30_000).toISOString(),
        },
        {
          counterpartUserId: "u-oldest",
          status: "accepted",
          respondedAt: new Date(acceptedMs - 60_000).toISOString(),
        },
      ],
      ["u-already-vouched"],
      ["u-dismissed"],
      nowMs,
    );

    expect(candidates.map((c) => c.counterpartUserId)).toEqual(["u-oldest", "u-newer"]);
  });
});
