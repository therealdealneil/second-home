import {
  getGujaratLocationById,
  latLngToRes7Cell,
  type AggregatedH3Cell,
} from "@second-home/shared";
import { describe, expect, it } from "vitest";
import {
  aggregateNeighborhoodSummaries,
  formatHexClusterHeadline,
  formatNeighborhoodHeadline,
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

    const mixedHiddenDistrictCell = makeCell({
      lat: 29.5522,
      lng: -98.2697,
      neighborhoodName: "Schertz / Cibolo",
      householdCount: 3,
      districts: [],
    });
    expect(formatHexClusterHeadline(mixedHiddenDistrictCell, null)).toBe(
      "3 households from multiple Gujarat districts live near Schertz / Cibolo",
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

  it("aggregates H3 cells into neighborhood summaries with weighted centroids and headlines", () => {
    const cells: AggregatedH3Cell[] = [
      makeCell({
        lat: 29.6472,
        lng: -98.4864,
        neighborhoodName: "Stone Oak",
        householdCount: 10,
        districts: ["Vadodara", "Ahmedabad"],
      }),
      makeCell({
        lat: 29.628,
        lng: -98.498,
        neighborhoodName: "Stone Oak",
        householdCount: 5,
        districts: ["Surat"],
      }),
      makeCell({
        lat: 29.5522,
        lng: -98.2697,
        neighborhoodName: "Schertz / Cibolo",
        householdCount: 3,
        districts: [],
      }),
    ];

    const summaries = aggregateNeighborhoodSummaries(cells);
    expect(summaries).toHaveLength(2);
    expect(summaries[0]?.name).toBe("Stone Oak");
    expect(summaries[0]?.householdCount).toBe(15);
    expect(summaries[0]?.hexCount).toBe(2);
    expect(summaries[0]?.districts).toEqual(["Ahmedabad", "Surat", "Vadodara"]);
    expect(formatNeighborhoodHeadline(summaries[0]!, null)).toBe(
      "15 households from 3 Gujarat districts live near Stone Oak",
    );

    const vadodara = getGujaratLocationById("vadodara-alkapuri") ?? null;
    expect(formatNeighborhoodHeadline(summaries[0]!, vadodara)).toBe(
      "15 households from Vadodara live near Stone Oak",
    );
    expect(formatNeighborhoodHeadline(summaries[1]!, null)).toBe(
      "3 households from multiple Gujarat districts live near Schertz / Cibolo",
    );

    const withInvalidCount = aggregateNeighborhoodSummaries([
      ...cells,
      makeCell({
        lat: 29.44,
        lng: -98.48,
        neighborhoodName: "Downtown / Pearl",
        householdCount: 0,
        districts: [],
      }),
    ]);
    expect(withInvalidCount).toHaveLength(2);
  });
});
