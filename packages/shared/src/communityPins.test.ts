import { describe, expect, it } from "vitest";
import {
  COMMUNITY_PIN_CATEGORY_META,
  CommunityPinNotesSchema,
  CreateCommunityPinPayloadSchema,
  communityPinsToGeoJson,
  mapRpcCommunityPinRowToPin,
  mapWebCommunityPinRowToPin,
  validateCommunityPinNotes,
} from "./communityPins";
import { COMMUNITY_PIN_CATEGORIES } from "./enums";

describe("communityPins shared module", () => {
  it("provides display metadata for every community pin category", () => {
    for (const category of COMMUNITY_PIN_CATEGORIES) {
      const meta = COMMUNITY_PIN_CATEGORY_META[category];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.shortLabel.length).toBeGreaterThan(0);
      expect(meta.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it("rejects URLs and phone numbers in community pin notes", () => {
    expect(CommunityPinNotesSchema.safeParse("Too short").success).toBe(false);
    expect(validateCommunityPinNotes("Visit https://spam.example for deals!").ok).toBe(false);
    expect(validateCommunityPinNotes("Message us on wa.me/12105550199 today").ok).toBe(false);
    expect(validateCommunityPinNotes("Call 210-555-0199 for catering orders").ok).toBe(false);
    expect(validateCommunityPinNotes("Call (210)\n555-0199 for catering.").ok).toBe(false);
    expect(
      validateCommunityPinNotes("Fresh undhiyu every Saturday morning near Medical Center!").ok,
    ).toBe(true);
    expect(
      validateCommunityPinNotes("Reopened 2025-10-12 with fresh khaman and fafda on weekends.").ok,
    ).toBe(true);
  });

  it("validates CreateCommunityPinPayloadSchema", () => {
    const valid = CreateCommunityPinPayloadSchema.safeParse({
      name: "Patel Brothers San Antonio",
      category: "grocery",
      neighborhoodName: "Medical Center",
      addressLine: "8420 Wurzbach Rd",
      notes: "Great selection of Gujarati farsan, fresh bhinda, and festive sweets.",
      lat: 29.5142,
      lng: -98.5731,
    });
    expect(valid.success).toBe(true);
  });

  it("maps web and RPC rows to CommunityPin and builds GeoJSON", () => {
    const webPin = mapWebCommunityPinRowToPin({
      id: "11111111-1111-4111-8111-111111111111",
      name: "BAPS Shri Swaminarayan Mandir",
      category: "temple",
      neighborhood_name: "Northeast Corridor",
      address_line: "12345 Nacogdoches Rd",
      notes: "Weekly sabha on Sundays and warm community gatherings.",
      lat: 29.552,
      lng: -98.404,
      endorsement_count: 14,
      created_at: "2026-12-15T10:00:00Z",
    });

    expect(webPin.neighborhoodName).toBe("Northeast Corridor");
    expect(webPin.endorsementCount).toBe(14);

    const rpcPin = mapRpcCommunityPinRowToPin({
      ...webPin,
      neighborhood_name: webPin.neighborhoodName,
      address_line: webPin.addressLine,
      endorsement_count: webPin.endorsementCount,
      created_at: webPin.createdAt,
      created_by_first_name: "Asha",
      created_by_verified_local: true,
      viewer_has_endorsed: true,
      distance_meters: 2450,
    });

    expect(rpcPin.createdByFirstName).toBe("Asha");
    expect(rpcPin.createdByVerifiedLocal).toBe(true);
    expect(rpcPin.viewerHasEndorsed).toBe(true);
    expect(rpcPin.distanceMeters).toBe(2450);

    const geoJson = communityPinsToGeoJson([webPin]);
    expect(geoJson.type).toBe("FeatureCollection");
    expect(geoJson.features).toHaveLength(1);
    expect(geoJson.features[0]?.geometry.coordinates).toEqual([-98.404, 29.552]);
    expect(geoJson.features[0]?.properties.shortLabel).toBe("Temple");
  });
});
