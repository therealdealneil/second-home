import {
  getGujaratLocationById,
  latLngToRes7Cell,
  type AggregatedH3Cell,
} from "@second-home/shared";
import { describe, expect, it } from "vitest";
import {
  formatHexClusterHeadline,
  getPopularGujaratOrigins,
  POPULAR_GUJARAT_ORIGIN_IDS,
  summarizeVisibleClusters,
} from "@/lib/explorerHelpers";

function makeCell(params: {
  lat: number;
  lng: number;
  neighborhoodName: string;
  householdCount: number;
  districts: AggregatedH3Cell["districts"];
}): AggregatedH3Cell {
  return {
    h3Index: latLngToRes7Cell(params.lat, params.lng),
    householdCount: params.householdCount,
    districts: params.districts,
    center: { lat: params.lat, lng: params.lng },
    neighborhoodName: params.neighborhoodName,
    boundary: [],
  };
}

describe("explorerHelpers", () => {
  it("resolves all popular Gujarat origin IDs from the gazetteer", () => {
    const popular = getPopularGujaratOrigins();
    expect(popular).toHaveLength(POPULAR_GUJARAT_ORIGIN_IDS.length);
    expect(popular.map((loc) => loc.id)).toEqual([...POPULAR_GUJARAT_ORIGIN_IDS]);
  });

  it("formats cluster headlines with selected origin or aggregated district count", () => {
    const stoneOakCell = makeCell({
      lat: 29.6472,
      lng: -98.4864,
      neighborhoodName: "Stone Oak",
      householdCount: 9,
      districts: ["Vadodara"],
    });
    const vadodara = getGujaratLocationById("vadodara-alkapuri") ?? null;
    expect(formatHexClusterHeadline(stoneOakCell, vadodara)).toBe(
      "9 households from Vadodara live near Stone Oak",
    );

    const multiDistrictCell = makeCell({
      lat: 29.5124,
      lng: -98.5742,
      neighborhoodName: "Medical Center",
      householdCount: 23,
      districts: ["Ahmedabad", "Surat", "Vadodara"],
    });
    expect(formatHexClusterHeadline(multiDistrictCell, null)).toBe(
      "23 households from 3 Gujarat districts live near Medical Center",
    );
  });

  it("summarizes visible clusters and ranks top neighborhoods descending", () => {
    const cells: AggregatedH3Cell[] = [
      makeCell({
        lat: 29.6472,
        lng: -98.4864,
        neighborhoodName: "Stone Oak",
        householdCount: 9,
        districts: ["Vadodara"],
      }),
      makeCell({
        lat: 29.628,
        lng: -98.498,
        neighborhoodName: "Stone Oak",
        householdCount: 6,
        districts: ["Surat"],
      }),
      makeCell({
        lat: 29.5124,
        lng: -98.5742,
        neighborhoodName: "Medical Center",
        householdCount: 23,
        districts: ["Ahmedabad"],
      }),
    ];

    const summary = summarizeVisibleClusters(cells);
    expect(summary.totalHouseholds).toBe(38);
    expect(summary.clusterCount).toBe(3);
    expect(summary.topNeighborhoods).toEqual([
      { name: "Medical Center", count: 23 },
      { name: "Stone Oak", count: 15 },
    ]);
  });
});
