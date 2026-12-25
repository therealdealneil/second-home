import { describe, expect, it } from "vitest";
import {
  ACCOUNT_STATUSES,
  AGE_BRACKETS,
  AccountStatusSchema,
  AgeBracketSchema,
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_REPORT_REASONS,
  COMMUNITY_PIN_STATUSES,
  CONNECTION_RELATIONSHIP_TYPES,
  CONNECTION_STATUSES,
  CommunityPinCategorySchema,
  CommunityPinReportReasonSchema,
  CommunityPinStatusSchema,
  ConnectionRecordSchema,
  ConnectionRelationshipTypeSchema,
  ConnectionStatusSchema,
  DeleteAccountRequestSchema,
  DeleteAccountResponseSchema,
  H3_RESOLUTION,
  LIFE_STAGES,
  LifeStageSchema,
  MAX_CURRENT_RADIUS_METERS,
  MAX_HOMETOWN_RADIUS_METERS,
  MIN_HOUSEHOLDS_PER_HEX,
  PROFESSION_FIELDS,
  ProfessionFieldSchema,
  YEARS_IN_METRO,
  YearsInMetroSchema,
  BIO_MAX_LENGTH,
  ALMA_MATER_MAX_LENGTH,
  FIRST_NAME_MAX_LENGTH,
  DISPLAY_LABEL_MAX_LENGTH,
  MAX_USER_INTERESTS,
  OtpCodeSchema,
  isPermittedAccountStatus,
  normalizePhoneE164,
} from "./enums";

// Expected values come from docs/03_data_privacy_schema.md (enum types).
describe("enum values match docs/03", () => {
  it("age brackets", () => {
    expect([...AGE_BRACKETS]).toEqual(["20s", "30s", "40s", "50s", "60_plus"]);
  });
  it("life stages", () => {
    expect([...LIFE_STAGES]).toEqual([
      "solo_student",
      "couple",
      "family_young_kids",
      "family_teens",
      "empty_nester_senior",
    ]);
  });
  it("account statuses", () => {
    expect([...ACCOUNT_STATUSES]).toEqual(["quarantined", "active", "paused", "suspended"]);
  });
  it("connection statuses", () => {
    expect([...CONNECTION_STATUSES]).toEqual(["pending", "accepted", "declined", "blocked"]);
  });
  it("connection relationship types", () => {
    expect([...CONNECTION_RELATIONSHIP_TYPES]).toEqual(["neighbor_intro", "known_friend"]);
  });
});

describe("schemas", () => {
  it.each([
    ["AgeBracketSchema", AgeBracketSchema, AGE_BRACKETS, "70s"],
    ["LifeStageSchema", LifeStageSchema, LIFE_STAGES, "unknown"],
    ["AccountStatusSchema", AccountStatusSchema, ACCOUNT_STATUSES, "banned"],
    ["ConnectionStatusSchema", ConnectionStatusSchema, CONNECTION_STATUSES, "ghosted"],
    [
      "ConnectionRelationshipTypeSchema",
      ConnectionRelationshipTypeSchema,
      CONNECTION_RELATIONSHIP_TYPES,
      "coworker",
    ],
    ["CommunityPinCategorySchema", CommunityPinCategorySchema, COMMUNITY_PIN_CATEGORIES, "park"],
    ["CommunityPinStatusSchema", CommunityPinStatusSchema, COMMUNITY_PIN_STATUSES, "archived"],
    [
      "CommunityPinReportReasonSchema",
      CommunityPinReportReasonSchema,
      COMMUNITY_PIN_REPORT_REASONS,
      "duplicate",
    ],
  ])("%s accepts every valid value and rejects invalid ones", (_name, schema, values, bad) => {
    for (const v of values) expect(schema.safeParse(v).success).toBe(true);
    expect(schema.safeParse(bad).success).toBe(false);
    expect(schema.safeParse(undefined).success).toBe(false);
  });

  it("defaults ConnectionRecordSchema relationshipType to neighbor_intro for legacy records", () => {
    const legacy = ConnectionRecordSchema.parse({
      status: "accepted",
      icebreakerText: "Kem cho!",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(legacy.relationshipType).toBe("neighbor_intro");

    const friend = ConnectionRecordSchema.parse({
      status: "accepted",
      relationshipType: "known_friend",
      icebreakerText: "",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(friend.relationshipType).toBe("known_friend");
  });
});

describe("privacy constants match docs/03 & docs/04", () => {
  it("has the expected values", () => {
    expect(H3_RESOLUTION).toBe(7);
    expect(MIN_HOUSEHOLDS_PER_HEX).toBe(2);
    expect(MAX_CURRENT_RADIUS_METERS).toBe(40_233);
    expect(MAX_HOMETOWN_RADIUS_METERS).toBe(80_467);
  });
});

describe("phone & OTP validation", () => {
  it("normalizes US and international phone numbers to E.164", () => {
    expect(normalizePhoneE164("+1 (210) 555-0199")).toBe("+12105550199");
    expect(normalizePhoneE164("2105550199")).toBe("+12105550199");
    expect(normalizePhoneE164("(210) 555-0199")).toBe("+12105550199");
    expect(normalizePhoneE164("+91 98765 43210")).toBe("+919876543210");
  });

  it("rejects invalid phone numbers", () => {
    expect(normalizePhoneE164("")).toBeNull();
    expect(normalizePhoneE164("12345")).toBeNull();
    expect(normalizePhoneE164("+0123456789")).toBeNull();
    expect(normalizePhoneE164("1234567890123456")).toBeNull();
  });

  it("validates 6-digit OTP codes", () => {
    expect(OtpCodeSchema.safeParse("123456").success).toBe(true);
    expect(OtpCodeSchema.safeParse("12345").success).toBe(false);
    expect(OtpCodeSchema.safeParse("12345a").success).toBe(false);
  });

  it("permits only active, paused, and pending_household account statuses", () => {
    expect(isPermittedAccountStatus("active")).toBe(true);
    expect(isPermittedAccountStatus("paused")).toBe(true);
    expect(isPermittedAccountStatus("pending_household")).toBe(true);
    expect(isPermittedAccountStatus("quarantined")).toBe(false);
    expect(isPermittedAccountStatus("suspended")).toBe(false);
    expect(isPermittedAccountStatus(null)).toBe(false);
  });

  it("validates DeleteAccountRequestSchema and DeleteAccountResponseSchema", () => {
    expect(DeleteAccountRequestSchema.safeParse({}).success).toBe(true);
    expect(DeleteAccountRequestSchema.safeParse({ appleRefreshToken: "tok-123" }).success).toBe(
      true,
    );
    expect(DeleteAccountRequestSchema.safeParse({ appleRefreshToken: 123 }).success).toBe(false);
    expect(DeleteAccountRequestSchema.safeParse({ unknownField: true }).success).toBe(false);

    expect(DeleteAccountResponseSchema.safeParse({ deleted: true }).success).toBe(true);
    expect(
      DeleteAccountResponseSchema.safeParse({ deleted: true, appleRevocation: "manual_required" })
        .success,
    ).toBe(true);
    expect(DeleteAccountResponseSchema.safeParse({ deleted: false }).success).toBe(false);
    expect(DeleteAccountResponseSchema.safeParse({}).success).toBe(false);
  });

  it("validates profile enrichment enums and constants", () => {
    expect(YEARS_IN_METRO).toEqual([
      "under_1_year",
      "1_to_3_years",
      "3_to_10_years",
      "10_plus_years",
    ]);
    for (const value of YEARS_IN_METRO) {
      expect(YearsInMetroSchema.safeParse(value).success).toBe(true);
    }
    expect(YearsInMetroSchema.safeParse("5_years").success).toBe(false);

    expect(PROFESSION_FIELDS).toEqual([
      "tech_engineering",
      "healthcare",
      "business_finance",
      "education",
      "student",
      "homemaker_family",
      "retired",
      "other",
    ]);
    for (const value of PROFESSION_FIELDS) {
      expect(ProfessionFieldSchema.safeParse(value).success).toBe(true);
    }
    expect(ProfessionFieldSchema.safeParse("finance").success).toBe(false);

    expect(BIO_MAX_LENGTH).toBe(160);
    expect(ALMA_MATER_MAX_LENGTH).toBe(60);
    expect(FIRST_NAME_MAX_LENGTH).toBe(60);
    expect(DISPLAY_LABEL_MAX_LENGTH).toBe(80);
    expect(MAX_USER_INTERESTS).toBe(5);
  });
});
