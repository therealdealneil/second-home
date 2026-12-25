import { describe, expect, it } from "vitest";
import {
  BlurredPreviewResponseSchema,
  CreateHouseholdResponseSchema,
  FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS,
  GpsHeartbeatResponseSchema,
  LiveConnectionRecordSchema,
  MapQueryResponseSchema,
  RegisterAppleKeyResponseSchema,
  RpcBlockedHouseholdRowsSchema,
  RpcConnectedHouseholdRowsSchema,
  RpcMyConnectionRowsSchema,
  SafeUserProfileRowSchema,
  SendConnectionResponseSchema,
  SendSmsOtpResponseSchema,
  UnblockHouseholdRowsSchema,
  UpdateHouseholdLocationResponseSchema,
  UpdateMyHometownRowsSchema,
  UpdateMyProfileRpcRowsSchema,
  WithdrawConnectionRowsSchema,
  mapBlurredPreviewResponseToResult,
  mapRpcBlockedHouseholdRow,
  mapRpcConnectedHouseholdToDetail,
  mapRpcHouseholdToPin,
  mapRpcMyConnectionRowToRecord,
  shouldSendForegroundHeartbeat,
  toActiveMatchedHouseholdPin,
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
              is_hometown_visit_verified: true,
              interests: ["Cricket", "Food & Chai"],
            },
            {
              user_id: "20000000-0000-4000-8000-000000000002",
              first_name: "Meera",
              avatar_url: null,
              age_bracket: "30s",
              hometown_name: "Alkapuri, Vadodara",
              hometown_district: "Vadodara",
              hometown_lat: 22.3119,
              hometown_lng: 73.1723,
              vouch_count: 1,
              interests: [],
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
    expect(pin.members[0]?.isHometownVisitVerified).toBe(true);
    expect(pin.members[1]?.isHometownVisitVerified).toBe(false);
  });

  it("validates GpsHeartbeatResponseSchema, SafeUserProfileRowSchema, and foreground heartbeat throttling", () => {
    expect(
      GpsHeartbeatResponseSchema.safeParse({
        recorded: true,
        heartbeatType: "san_antonio_local",
        isVerifiedLocal: true,
        isHometownVisitVerified: false,
      }).success,
    ).toBe(true);

    expect(
      GpsHeartbeatResponseSchema.safeParse({
        recorded: true,
        heartbeatType: "hometown_visit",
        isVerifiedLocal: false,
        isHometownVisitVerified: true,
      }).success,
    ).toBe(true);

    expect(
      GpsHeartbeatResponseSchema.safeParse({
        recorded: false,
        heartbeatType: "none",
        isVerifiedLocal: false,
        isHometownVisitVerified: false,
      }).success,
    ).toBe(true);

    expect(
      GpsHeartbeatResponseSchema.safeParse({
        recorded: true,
        heartbeatType: "invalid_type",
        isVerifiedLocal: true,
        isHometownVisitVerified: false,
      }).success,
    ).toBe(false);

    const parsedProfileWithDefault = SafeUserProfileRowSchema.parse({
      id: "20000000-0000-4000-8000-000000000001",
      household_id: "10000000-0000-4000-8000-000000000001",
      is_household_admin: true,
      first_name: "Aarav",
      age_bracket: "30s",
      hometown_name: "Navrangpura, Ahmedabad",
      hometown_district: "Ahmedabad",
      interests: ["Cricket"],
      status: "active",
      whatsapp_alerts_opt_in: false,
    });
    expect(parsedProfileWithDefault.is_hometown_visit_verified).toBe(false);

    const parsedProfileVerified = SafeUserProfileRowSchema.parse({
      id: "20000000-0000-4000-8000-000000000001",
      household_id: "10000000-0000-4000-8000-000000000001",
      is_household_admin: true,
      first_name: "Aarav",
      age_bracket: "30s",
      hometown_name: "Navrangpura, Ahmedabad",
      hometown_district: "Ahmedabad",
      interests: ["Cricket"],
      status: "active",
      is_hometown_visit_verified: true,
      whatsapp_alerts_opt_in: true,
    });
    expect(parsedProfileVerified.is_hometown_visit_verified).toBe(true);

    expect(shouldSendForegroundHeartbeat({ lastSentAtMs: null, nowMs: 1_000 })).toBe(true);
    expect(
      shouldSendForegroundHeartbeat({
        lastSentAtMs: 10_000,
        nowMs: 10_000 + FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS - 1,
      }),
    ).toBe(false);
    expect(
      shouldSendForegroundHeartbeat({
        lastSentAtMs: 10_000,
        nowMs: 10_000 + FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS,
      }),
    ).toBe(true);
    expect(
      shouldSendForegroundHeartbeat({
        lastSentAtMs: 10_000,
        nowMs: 10_000 + FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS + 5_000,
      }),
    ).toBe(true);
    // Clock skew backwards
    expect(shouldSendForegroundHeartbeat({ lastSentAtMs: 50_000, nowMs: 40_000 })).toBe(true);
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

  it("parses list_my_connections RPC rows and suppresses coordinates for paused counterparts", () => {
    const parsed = RpcMyConnectionRowsSchema.parse([
      {
        connection_id: "30000000-0000-4000-8000-000000000001",
        direction: "incoming",
        status: "accepted",
        relationship_type: "known_friend",
        icebreaker_text: null,
        created_at: "2026-12-20T12:00:00.000Z",
        responded_at: "2026-12-21T12:00:00.000Z",
        counterpart_user_id: "20000000-0000-4000-8000-000000000002",
        counterpart_first_name: "Meera",
        counterpart_hometown_name: "Alkapuri, Vadodara",
        counterpart_hometown_district: "Vadodara",
        counterpart_hometown_lat: 22.3119,
        counterpart_hometown_lng: 73.1723,
        counterpart_is_paused: true,
        counterpart_household_id: "10000000-0000-4000-8000-000000000002",
        counterpart_household_label: "Shah Household",
        counterpart_neighborhood_name: "Stone Oak",
        counterpart_public_lat: 29.64,
        counterpart_public_lng: -98.48,
      },
    ]);

    const mapped = mapRpcMyConnectionRowToRecord(parsed[0]!);
    expect(mapped.relationshipType).toBe("known_friend");
    expect(mapped.icebreakerText).toBe("");
    expect(mapped.counterpartIsPaused).toBe(true);
    expect(mapped.counterpartPublicLat).toBeNull();
    expect(mapped.counterpartPublicLng).toBeNull();
    expect(mapped.counterpartHometownLat).toBe(22.3119);
  });

  it("parses list_my_connected_households and returns null active pin when paused", () => {
    const rows = RpcConnectedHouseholdRowsSchema.parse([
      {
        household_id: "10000000-0000-4000-8000-000000000001",
        display_label: "Patel Household",
        life_stage: "couple",
        neighborhood_name: "Medical Center",
        is_verified_local: true,
        has_active_pin: true,
        public_lat: 29.5124,
        public_lng: -98.5742,
        distance_meters: 1609.344,
        members: [
          {
            user_id: "20000000-0000-4000-8000-000000000001",
            first_name: "Rohan",
            hometown_name: "Ahmedabad",
            hometown_district: "Ahmedabad",
            hometown_lat: 23.03,
            hometown_lng: 72.56,
            vouch_count: 1,
            interests: ["Cricket"],
          },
        ],
      },
      {
        household_id: "10000000-0000-4000-8000-000000000002",
        display_label: "Paused Household",
        life_stage: "family_young_kids",
        neighborhood_name: "Stone Oak",
        is_verified_local: false,
        has_active_pin: false,
        public_lat: null,
        public_lng: null,
        distance_meters: null,
        members: [
          {
            user_id: "20000000-0000-4000-8000-000000000002",
            first_name: "Priya",
            hometown_name: "Surat",
            hometown_district: "Surat",
            hometown_lat: 21.17,
            hometown_lng: 72.83,
            vouch_count: 0,
            interests: [],
          },
        ],
      },
    ]);

    const activeDetail = mapRpcConnectedHouseholdToDetail(rows[0]!, "Ahmedabad");
    expect(activeDetail.hasActivePin).toBe(true);
    expect(activeDetail.distanceMiles).toBeCloseTo(1, 5);
    expect(activeDetail.matchesExactHometown).toBe(true);
    expect(toActiveMatchedHouseholdPin(activeDetail)?.householdId).toBe(
      "10000000-0000-4000-8000-000000000001",
    );

    const pausedDetail = mapRpcConnectedHouseholdToDetail(rows[1]!, "Ahmedabad");
    expect(pausedDetail.hasActivePin).toBe(false);
    expect(pausedDetail.distanceMiles).toBeNull();
    expect(toActiveMatchedHouseholdPin(pausedDetail)).toBeNull();
  });

  it("validates WithdrawConnectionRowsSchema and SendConnectionResponseSchema relationshipType", () => {
    const withdrawn = WithdrawConnectionRowsSchema.parse([
      {
        connection_id: "30000000-0000-4000-8000-000000000001",
        recipient_id: "20000000-0000-4000-8000-000000000002",
      },
    ]);
    expect(withdrawn[0]?.recipient_id).toBe("20000000-0000-4000-8000-000000000002");

    expect(
      SendConnectionResponseSchema.parse({
        connectionId: "30000000-0000-4000-8000-000000000001",
        recipientId: "20000000-0000-4000-8000-000000000002",
        status: "pending",
        createdAt: "2026-12-24T12:00:00.000Z",
      }).relationshipType,
    ).toBe("neighbor_intro");

    expect(
      SendConnectionResponseSchema.parse({
        connectionId: "30000000-0000-4000-8000-000000000001",
        recipientId: "20000000-0000-4000-8000-000000000002",
        status: "pending",
        relationshipType: "known_friend",
        createdAt: "2026-12-24T12:00:00.000Z",
      }).relationshipType,
    ).toBe("known_friend");
  });

  it("maps profile enrichment fields on connections, members, and update_my_profile rows", () => {
    const connRows = RpcMyConnectionRowsSchema.parse([
      {
        connection_id: "30000000-0000-4000-8000-000000000009",
        direction: "incoming",
        status: "pending",
        relationship_type: "neighbor_intro",
        icebreaker_text: "Kem cho!",
        created_at: "2026-12-25T10:00:00.000Z",
        responded_at: null,
        counterpart_user_id: "20000000-0000-4000-8000-000000000009",
        counterpart_first_name: "Kavita",
        counterpart_avatar_url: "https://cdn.example.com/kavita.jpg",
        counterpart_age_bracket: "30s",
        counterpart_hometown_name: "Vesu, Surat",
        counterpart_hometown_district: "Surat",
        counterpart_household_id: "10000000-0000-4000-8000-000000000009",
        counterpart_interests: ["Food & Chai", "Parenting"],
        counterpart_bio: "Pediatrician who moved from Surat in 2021.",
        counterpart_years_in_metro: "3_to_10_years",
        counterpart_profession_field: "healthcare",
        counterpart_alma_mater: "B.J. Medical College",
      },
    ]);
    const mapped = mapRpcMyConnectionRowToRecord(connRows[0]!);
    expect(mapped.counterpartInterests).toEqual(["Food & Chai", "Parenting"]);
    expect(mapped.counterpartBio).toBe("Pediatrician who moved from Surat in 2021.");
    expect(mapped.counterpartYearsInMetro).toBe("3_to_10_years");
    expect(mapped.counterpartProfessionField).toBe("healthcare");
    expect(mapped.counterpartAlmaMater).toBe("B.J. Medical College");

    const updated = UpdateMyProfileRpcRowsSchema.parse([
      {
        user_id: "20000000-0000-4000-8000-000000000009",
        household_id: "10000000-0000-4000-8000-000000000009",
        is_household_admin: true,
        first_name: "Kavita",
        avatar_url: null,
        age_bracket: "30s",
        interests: ["Parenting"],
        bio: "Hello San Antonio!",
        years_in_metro: "3_to_10_years",
        profession_field: "healthcare",
        alma_mater: "MSU Baroda",
        display_label: "Shah Household",
        life_stage: "family_young_kids",
      },
    ]);
    expect(updated[0]?.alma_mater).toBe("MSU Baroda");
    expect(updated[0]?.display_label).toBe("Shah Household");
  });

  it("parses and maps list_blocked_households and unblock_household RPC rows", () => {
    const blockedRows = RpcBlockedHouseholdRowsSchema.parse([
      {
        household_id: "10000000-0000-4000-8000-000000000009",
        display_label: null,
        neighborhood_name: "  Stone Oak  ",
        blocked_at: "2026-12-25T12:00:00.000Z",
      },
    ]);
    const mapped = mapRpcBlockedHouseholdRow(blockedRows[0]!);
    expect(mapped).toEqual({
      householdId: "10000000-0000-4000-8000-000000000009",
      displayLabel: "Blocked Household",
      neighborhoodName: "Stone Oak",
      blockedAt: "2026-12-25T12:00:00.000Z",
    });

    const unblocked = UnblockHouseholdRowsSchema.parse([
      {
        unblocked_household_id: "10000000-0000-4000-8000-000000000009",
        removed_count: 2,
      },
    ]);
    expect(unblocked[0]?.removed_count).toBe(2);
  });

  it("validates update_my_hometown and update-household-location schemas", () => {
    const hometown = UpdateMyHometownRowsSchema.parse([
      {
        hometown_name: "Alkapuri, Vadodara",
        hometown_district: "Vadodara",
        hometown_lat: 22.3119,
        hometown_lng: 73.1723,
        is_hometown_visit_verified: false,
      },
    ]);
    expect(hometown[0]?.hometown_district).toBe("Vadodara");
    expect(hometown[0]?.is_hometown_visit_verified).toBe(false);

    const updated = UpdateHouseholdLocationResponseSchema.parse({
      householdId: "10000000-0000-4000-8000-000000000001",
      neighborhoodName: "Stone Oak",
      h3IndexRes7: "87489e64cffffff",
      publicLat: 29.651,
      publicLng: -98.481,
      isVerifiedLocal: false,
      locationUpdatedAt: "2026-12-25T15:00:00.000Z",
    });
    expect(updated.neighborhoodName).toBe("Stone Oak");
    expect(updated.isVerifiedLocal).toBe(false);
  });
});
