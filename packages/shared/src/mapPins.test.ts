import { describe, expect, it } from "vitest";
import {
  CONNECTION_BADGE_COLORS,
  MAP_CLUSTER_MAX_ZOOM,
  MAP_PIN_PALETTE,
  buildBlurredPinsGeoJSON,
  buildDiscoveryPinsGeoJSON,
  buildGujaratPinsGeoJSON,
  extractUniqueHouseholdIdsFromFeatures,
  getLeadMemberInitial,
  getShortHouseholdLabel,
  resolvePinColor,
  shouldOpenClusterPicker,
} from "./mapPins";
import type { GujaratProjectedPin, MatchedHouseholdPin } from "./spatial";

function makeDiscoveryPin(overrides: Partial<MatchedHouseholdPin> = {}): MatchedHouseholdPin {
  return {
    householdId: "hh-1",
    displayLabel: "Patel Family",
    lifeStage: "family_young_kids",
    neighborhoodName: "Stone Oak",
    isVerifiedLocal: true,
    publicLng: -98.4864,
    publicLat: 29.6472,
    distanceMeters: 1609,
    distanceMiles: 1,
    matchesExactHometown: true,
    members: [
      {
        userId: "u-1",
        firstName: "Aarav",
        avatarUrl: null,
        ageBracket: "30s",
        hometownName: "Alkapuri, Vadodara, Gujarat",
        hometownDistrict: "Vadodara",
        hometownLat: 22.31,
        hometownLng: 73.17,
        vouchCount: 2,
        interests: ["Cricket"],
      },
    ],
    ...overrides,
  };
}

function makeGujaratPin(overrides: Partial<GujaratProjectedPin> = {}): GujaratProjectedPin {
  const base = makeDiscoveryPin();
  return {
    pinId: "hh-1:22.31,73.17",
    householdId: base.householdId,
    displayLabel: base.displayLabel,
    lifeStage: base.lifeStage,
    neighborhoodName: base.neighborhoodName,
    isVerifiedLocal: base.isVerifiedLocal,
    distanceMeters: base.distanceMeters,
    distanceMiles: base.distanceMiles,
    matchesExactHometown: base.matchesExactHometown,
    hometownName: "Alkapuri, Vadodara, Gujarat",
    hometownDistrict: "Vadodara",
    lat: 22.31,
    lng: 73.17,
    originLat: 22.31,
    originLng: 73.17,
    members: base.members,
    totalHouseholdMembers: 1,
    isMultiOriginHousehold: false,
    ...overrides,
  };
}

describe("mapPins helpers", () => {
  it("extracts short household label cleanly", () => {
    expect(getShortHouseholdLabel("Patel Family")).toBe("Patel");
    expect(getShortHouseholdLabel("  Shah-Desai   Household ")).toBe("Shah-Desai");
    expect(getShortHouseholdLabel("")).toBe("");
    expect(getShortHouseholdLabel("   ")).toBe("   ");
  });

  it("extracts lead member initial with fallback", () => {
    expect(getLeadMemberInitial([{ firstName: "  meera" }], "Patel Family")).toBe("M");
    expect(getLeadMemberInitial([{ firstName: "  " }], "shah Family")).toBe("S");
    expect(getLeadMemberInitial([], "")).toBe("?");
  });

  it("prioritizes connection badge color over palette fallback", () => {
    expect(resolvePinColor(0, "connected")).toBe(CONNECTION_BADGE_COLORS.connected);
    expect(resolvePinColor(1, "known_friend")).toBe(CONNECTION_BADGE_COLORS.known_friend);
    expect(resolvePinColor(2, "incoming_pending")).toBe(CONNECTION_BADGE_COLORS.incoming_pending);
    expect(resolvePinColor(3, "outgoing_pending")).toBe(CONNECTION_BADGE_COLORS.outgoing_pending);
    expect(resolvePinColor(0, null)).toBe(MAP_PIN_PALETTE[0]);
    expect(resolvePinColor(5, null)).toBe(MAP_PIN_PALETTE[0]);
  });

  it("builds San Antonio discovery GeoJSON with [lng, lat] and badge precedence", () => {
    const fc = buildDiscoveryPinsGeoJSON(
      [makeDiscoveryPin({ householdId: "hh-1" }), makeDiscoveryPin({ householdId: "hh-2" })],
      { "hh-1": "connected" },
    );

    expect(fc.type).toBe("FeatureCollection");
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0]?.geometry.coordinates).toEqual([-98.4864, 29.6472]);
    expect(fc.features[0]?.properties).toEqual({
      householdId: "hh-1",
      shortLabel: "Patel",
      initial: "A",
      memberCount: 1,
      isVerifiedLocal: true,
      connectionBadge: "connected",
      pinColor: CONNECTION_BADGE_COLORS.connected,
    });
    expect(fc.features[1]?.properties.connectionBadge).toBe("");
    expect(fc.features[1]?.properties.pinColor).toBe(MAP_PIN_PALETTE[1]);
  });

  it("builds Gujarat GeoJSON using projected [lng, lat] coordinates", () => {
    const fc = buildGujaratPinsGeoJSON(
      [makeGujaratPin({ isMultiOriginHousehold: true, lat: 23.02, lng: 72.57 })],
      { "hh-1": "known_friend" },
    );

    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]?.id).toBe("hh-1:22.31,73.17");
    expect(fc.features[0]?.geometry.coordinates).toEqual([72.57, 23.02]);
    expect(fc.features[0]?.properties.isMultiOriginHousehold).toBe(true);
    expect(fc.features[0]?.properties.pinColor).toBe(CONNECTION_BADGE_COLORS.known_friend);
  });

  it("builds privacy-safe blurred preview GeoJSON without names or personal fields", () => {
    const fc = buildBlurredPinsGeoJSON([makeDiscoveryPin({ householdId: "preview_1" })]);
    const props = fc.features[0]?.properties;

    expect(fc.features[0]?.geometry.coordinates).toEqual([-98.4864, 29.6472]);
    expect(Object.keys(props ?? {}).sort()).toEqual(["householdId", "memberCount", "pinColor"]);
    expect(props).toEqual({
      householdId: "preview_1",
      memberCount: 1,
      pinColor: MAP_PIN_PALETTE[0],
    });
  });

  it("decides when a cluster tap should open the picker sheet instead of zooming", () => {
    expect(shouldOpenClusterPicker({ currentZoom: 10.5, expansionZoom: 12.2 })).toBe(false);
    expect(shouldOpenClusterPicker({ currentZoom: 11.0, expansionZoom: null })).toBe(true);
    expect(shouldOpenClusterPicker({ currentZoom: MAP_CLUSTER_MAX_ZOOM, expansionZoom: 14 })).toBe(
      true,
    );
    expect(
      shouldOpenClusterPicker({ currentZoom: MAP_CLUSTER_MAX_ZOOM - 0.05, expansionZoom: 14 }),
    ).toBe(true);
    expect(shouldOpenClusterPicker({ currentZoom: 12.0, expansionZoom: 12.1 })).toBe(true);
  });

  it("extracts unique household IDs from FeatureCollections and raw arrays", () => {
    const rawFeatures = [
      { properties: { householdId: "hh-1" } },
      { properties: { cluster: true, householdId: "should-skip" } },
      { properties: { householdId: "hh-2" } },
      { properties: { householdId: "hh-1" } },
      { properties: { householdId: "" } },
      { properties: null },
      null,
      "invalid",
    ];

    expect(extractUniqueHouseholdIdsFromFeatures(rawFeatures)).toEqual(["hh-1", "hh-2"]);
    expect(extractUniqueHouseholdIdsFromFeatures({ features: rawFeatures })).toEqual([
      "hh-1",
      "hh-2",
    ]);
    expect(extractUniqueHouseholdIdsFromFeatures(null)).toEqual([]);
    expect(extractUniqueHouseholdIdsFromFeatures({})).toEqual([]);
  });
});
