import { latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";
import {
  aggregateWebH3DensityCells,
  h3CellsToGeoJson,
  h3CellsToLabelPointsGeoJson,
  isValidRes7H3Cell,
  WebH3DensityResponseSchema,
  type WebH3DensityRow,
} from "./h3";

const STONE_OAK_HEX = latLngToCell(29.6472, -98.4864, 7);
const MEDICAL_CENTER_HEX = latLngToCell(29.5124, -98.5742, 7);
const RES_6_HEX = latLngToCell(29.5124, -98.5742, 6);

describe("H3 web density helpers", () => {
  it("validates resolution-7 H3 cell IDs and rejects other resolutions or invalid strings", () => {
    expect(isValidRes7H3Cell(STONE_OAK_HEX)).toBe(true);
    expect(isValidRes7H3Cell(RES_6_HEX)).toBe(false);
    expect(isValidRes7H3Cell("not-an-h3-cell")).toBe(false);
    expect(isValidRes7H3Cell("")).toBe(false);
  });

  it("enforces k-anonymity (>= 2) and rejects rows below threshold in schema and aggregator", () => {
    const parsed = WebH3DensityResponseSchema.safeParse({
      cells: [{ h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 1 }],
      count: 1,
    });
    expect(parsed.success).toBe(false);

    const rows = [
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 1 },
      { h3_index_res7: MEDICAL_CENTER_HEX, hometown_district: "Ahmedabad", household_count: 4 },
      { h3_index_res7: "bad-cell", hometown_district: "Surat", household_count: 8 },
      { h3_index_res7: RES_6_HEX, hometown_district: "Surat", household_count: 5 },
    ] as unknown as WebH3DensityRow[];

    const cells = aggregateWebH3DensityCells(rows);
    expect(cells).toHaveLength(1);
    expect(cells[0]?.h3Index).toBe(MEDICAL_CENTER_HEX);
    expect(cells[0]?.householdCount).toBe(4);
    expect(cells[0]?.neighborhoodName).toBe("Medical Center");
  });

  it("aggregates multiple districts in the same hex cell and supports district filtering", () => {
    const rows: WebH3DensityRow[] = [
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 5 },
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Ahmedabad", household_count: 4 },
      { h3_index_res7: MEDICAL_CENTER_HEX, hometown_district: "Surat", household_count: 6 },
    ];

    const allCells = aggregateWebH3DensityCells(rows);
    expect(allCells).toHaveLength(2);
    expect(allCells[0]?.h3Index).toBe(STONE_OAK_HEX);
    expect(allCells[0]?.householdCount).toBe(9);
    expect(allCells[0]?.districts).toEqual(["Ahmedabad", "Vadodara"]);
    expect(allCells[0]?.neighborhoodName).toBe("Stone Oak");

    const vadodaraOnly = aggregateWebH3DensityCells(rows, "Vadodara");
    expect(vadodaraOnly).toHaveLength(1);
    expect(vadodaraOnly[0]?.householdCount).toBe(5);
    expect(vadodaraOnly[0]?.districts).toEqual(["Vadodara"]);
  });

  it("uses distinct cell_totals on unfiltered aggregation to avoid double-counting multi-origin households", () => {
    const rows: WebH3DensityRow[] = [
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 2 },
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Ahmedabad", household_count: 2 },
    ];
    const cellTotals = [{ h3_index_res7: STONE_OAK_HEX, household_count: 3 }];

    const unfiltered = aggregateWebH3DensityCells(rows, undefined, cellTotals);
    expect(unfiltered).toHaveLength(1);
    expect(unfiltered[0]?.householdCount).toBe(3);
    expect(unfiltered[0]?.districts).toEqual(["Ahmedabad", "Vadodara"]);

    // Filtered district requests keep exact district-specific counts
    const filtered = aggregateWebH3DensityCells(rows, "Vadodara", cellTotals);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.householdCount).toBe(2);
  });

  it("emits closed [lng, lat] GeoJSON polygon rings and centroid label points", () => {
    const cells = aggregateWebH3DensityCells([
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 3 },
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Surat", household_count: 2 },
      { h3_index_res7: STONE_OAK_HEX, hometown_district: "Rajkot", household_count: 2 },
    ]);

    const polygonCollection = h3CellsToGeoJson(cells);
    expect(polygonCollection.features).toHaveLength(1);
    const feature = polygonCollection.features[0];
    const ring = feature?.geometry.coordinates[0] ?? [];
    expect(ring.length).toBeGreaterThanOrEqual(7);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    // San Antonio longitude is negative (~ -98.x), latitude is positive (~ 29.x)
    expect(ring[0]?.[0]).toBeLessThan(-97);
    expect(ring[0]?.[1]).toBeGreaterThan(28);
    expect(feature?.properties.districtsSummary).toBe("Rajkot, Surat +1");

    const labelCollection = h3CellsToLabelPointsGeoJson(cells);
    expect(labelCollection.features).toHaveLength(1);
    expect(labelCollection.features[0]?.properties.householdCount).toBe(7);
  });
});
