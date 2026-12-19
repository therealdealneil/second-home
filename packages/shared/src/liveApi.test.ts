import { describe, expect, it } from "vitest";
import {
  BlurredPreviewResponseSchema,
  CreateHouseholdResponseSchema,
  LiveConnectionRecordSchema,
  MapQueryResponseSchema,
  RegisterAppleKeyResponseSchema,
  SendSmsOtpResponseSchema,
  mapBlurredPreviewResponseToResult,
  mapRpcHouseholdToPin,
} from "./liveApi";

describe("liveApi schemas and mappers", () => {
  it("parses and maps find_matching_households RPC rows into MatchedHouseholdPin", () => {
    const raw = {
      households: [
        {
          household_id: "10000000-0000-4000-8000-000000000001",
          display_label: "Patel Household",
          life_stage: "family_young_kids",
          neighborhood_name: "Medical Center",
          is_verified_local: true,
          public_lng: -98.5742,
          public_lat: 29.5124,
          distance_meters: 1609.344,
          members: [
            {
              user_id: "20000000-0000-4000-8000-000000000001",
              first_name: "Aarav",
              avatar_url: null,
              age_bracket: "30s",
              hometown_name: "Navrangpura, Ahmedabad",
              hometown_district: "Ahmedabad",
              hometown_lat: 23.0365,
              hometown_lng: 72.5611,
              vouch_count: 2,
              interests: ["Cricket", "Food & Chai"],
            },
          ],
        },
      ],
      count: 1,
    };

    const parsed = MapQueryResponseSchema.parse(raw);
    const pin = mapRpcHouseholdToPin(parsed.households[0]!, "Ahmedabad");
    expect(pin.householdId).toBe("10000000-0000-4000-8000-000000000001");
    expect(pin.distanceMiles).toBeCloseTo(1, 5);
    expect(pin.matchesExactHometown).toBe(true);
    expect(pin.members[0]?.firstName).toBe("Aarav");
  });

  it("maps BlurredPreviewResponse into BlurredPreviewResult with dynamic zoom fallback", () => {
    const parsed = BlurredPreviewResponseSchema.parse({
      exactMatchCount: 1,
      nearby2MiCount: 2,
      totalCount: 5,
      usedAllGujaratFallback: true,
      effectiveRadiusMeters: 24_140.16,
      blurredPins: [
        { public_lat: 29.51, public_lng: -98.57, member_count: 2 },
        { public_lat: 29.52, public_lng: -98.58, member_count: 1 },
      ],
    });

    const mapped = mapBlurredPreviewResponseToResult(parsed);
    expect(mapped.scope).toBe("all_gujarat_fallback");
    expect(mapped.fallbackTriggered).toBe(true);
    expect(mapped.activeRadiusMiles).toBe(15);
    expect(mapped.withinTwoMilesCount).toBe(2);
    expect(mapped.households).toHaveLength(2);
  });

  it("validates CreateHouseholdResponse and LiveConnectionRecord schemas", () => {
    expect(
      CreateHouseholdResponseSchema.safeParse({
        householdId: "10000000-0000-4000-8000-000000000001",
        displayLabel: "Shah Household",
        lifeStage: "couple",
        neighborhoodName: "Stone Oak",
        h3IndexRes7: "874896c00ffffff",
        publicLat: 29.64,
        publicLng: -98.48,
        inviteCode: "abc123def",
        status: "active",
        isVerifiedLocal: false,
      }).success,
    ).toBe(true);

    expect(
      LiveConnectionRecordSchema.safeParse({
        connectionId: "30000000-0000-4000-8000-000000000001",
        direction: "incoming",
        counterpartUserId: "20000000-0000-4000-8000-000000000002",
        counterpartFirstName: "Meera",
        counterpartHometownName: "Vadodara",
        counterpartHometownDistrict: "Vadodara",
        counterpartHouseholdId: "10000000-0000-4000-8000-000000000002",
        status: "pending",
        icebreakerText: "Kem cho! Would love to connect.",
        createdAt: "2026-12-08T12:00:00.000Z",
        respondedAt: null,
      }).success,
    ).toBe(true);

    expect(
      RegisterAppleKeyResponseSchema.safeParse({
        registered: true,
        keyId: "key-123",
      }).success,
    ).toBe(true);
    expect(
      RegisterAppleKeyResponseSchema.safeParse({
        registered: false,
        keyId: "key-123",
      }).success,
    ).toBe(false);
  });

  it("validates SendSmsOtpResponseSchema", () => {
    expect(SendSmsOtpResponseSchema.safeParse({ sent: true }).success).toBe(true);
    expect(SendSmsOtpResponseSchema.safeParse({ sent: false }).success).toBe(false);
    expect(SendSmsOtpResponseSchema.safeParse({}).success).toBe(false);
  });
});
