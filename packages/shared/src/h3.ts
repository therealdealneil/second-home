import { cellToBoundary, cellToLatLng, getResolution, isValidCell, latLngToCell } from "h3-js";
import { z } from "zod";
import { H3_RESOLUTION, MIN_HOUSEHOLDS_PER_HEX } from "./enums";
import { GujaratDistrictSchema, type GujaratDistrict } from "./locations";
import { inferSanAntonioNeighborhood, type LatLng } from "./spatial";

export const WebH3DensityRowSchema = z.object({
  h3_index_res7: z.string().trim().min(1),
  hometown_district: GujaratDistrictSchema,
  household_count: z.coerce.number().int().min(MIN_HOUSEHOLDS_PER_HEX),
});
export type WebH3DensityRow = z.infer<typeof WebH3DensityRowSchema>;

export const WebH3CellTotalRowSchema = z.object({
  h3_index_res7: z.string().trim().min(1),
  household_count: z.coerce.number().int().min(MIN_HOUSEHOLDS_PER_HEX),
});
export type WebH3CellTotalRow = z.infer<typeof WebH3CellTotalRowSchema>;

export const WebH3DensityResponseSchema = z.object({
  cells: z.array(WebH3DensityRowSchema),
  count: z.coerce.number().int().min(0),
  cell_totals: z.array(WebH3CellTotalRowSchema).optional(),
});
export type WebH3DensityResponse = z.infer<typeof WebH3DensityResponseSchema>;

export type AggregatedH3Cell = {
  h3Index: string;
  householdCount: number;
  districts: GujaratDistrict[];
  center: LatLng;
  neighborhoodName: string;
  /** Closed GeoJSON ring in [lng, lat] coordinate order. */
  boundary: Array<[number, number]>;
};

export type H3HexFeatureProperties = {
  h3Index: string;
  householdCount: number;
  neighborhoodName: string;
  districtsSummary: string;
};

export type H3HexFeatureCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id: string;
    properties: H3HexFeatureProperties;
    geometry: {
      type: "Polygon";
      coordinates: [Array<[number, number]>];
    };
  }>;
};

export type H3LabelFeatureCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id: string;
    properties: {
      h3Index: string;
      householdCount: number;
    };
    geometry: {
      type: "Point";
      coordinates: [number, number];
    };
  }>;
};

/**
 * Validates that an H3 index string is a syntactically valid resolution-7 cell.
 */
export function isValidRes7H3Cell(index: string): boolean {
  const trimmed = index.trim();
  if (!trimmed || !isValidCell(trimmed)) {
    return false;
  }
  return getResolution(trimmed) === H3_RESOLUTION;
}

/**
 * Computes the H3 resolution-7 cell index for a given latitude and longitude.
 */
export function latLngToRes7Cell(lat: number, lng: number): string {
  return latLngToCell(lat, lng, H3_RESOLUTION);
}

/**
 * Aggregates k-anonymous (`>= MIN_HOUSEHOLDS_PER_HEX`) H3 resolution-7 rows into
 * render-ready cells with centroids, closed [lng, lat] polygon rings, and inferred
 * San Antonio neighborhoods.
 */
export function aggregateWebH3DensityCells(
  rows: readonly WebH3DensityRow[],
  districtFilter?: GujaratDistrict,
  cellTotals?: readonly WebH3CellTotalRow[],
): AggregatedH3Cell[] {
  const buckets = new Map<
    string,
    {
      householdCount: number;
      districts: Set<GujaratDistrict>;
    }
  >();

  for (const row of rows) {
    const h3Index = row.h3_index_res7.trim();
    const count = Number(row.household_count);
    if (!Number.isInteger(count) || count < MIN_HOUSEHOLDS_PER_HEX) {
      continue;
    }
    if (!isValidRes7H3Cell(h3Index)) {
      continue;
    }
    if (districtFilter && row.hometown_district !== districtFilter) {
      continue;
    }

    const existing = buckets.get(h3Index);
    if (existing) {
      existing.householdCount += count;
      existing.districts.add(row.hometown_district);
    } else {
      buckets.set(h3Index, {
        householdCount: count,
        districts: new Set([row.hometown_district]),
      });
    }
  }

  // When unfiltered and distinct per-cell totals are supplied by the backend,
  // use those authoritative distinct household counts instead of summing
  // potentially overlapping cross-district rows.
  if (!districtFilter && cellTotals) {
    for (const totalRow of cellTotals) {
      const h3Index = totalRow.h3_index_res7.trim();
      const count = Number(totalRow.household_count);
      if (!Number.isInteger(count) || count < MIN_HOUSEHOLDS_PER_HEX) {
        continue;
      }
      if (!isValidRes7H3Cell(h3Index)) {
        continue;
      }
      const existing = buckets.get(h3Index);
      if (existing) {
        existing.householdCount = count;
      } else {
        buckets.set(h3Index, {
          householdCount: count,
          districts: new Set(),
        });
      }
    }
  }

  const cells: AggregatedH3Cell[] = [];
  for (const [h3Index, bucket] of buckets) {
    if (bucket.householdCount < MIN_HOUSEHOLDS_PER_HEX) {
      continue;
    }

    const [lat, lng] = cellToLatLng(h3Index);
    const center: LatLng = { lat, lng };
    const ring = cellToBoundary(h3Index, true) as Array<[number, number]>;
    if (ring.length < 3) {
      continue;
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    const closedBoundary =
      first && last && (first[0] !== last[0] || first[1] !== last[1]) ? [...ring, first] : ring;

    cells.push({
      h3Index,
      householdCount: bucket.householdCount,
      districts: [...bucket.districts].sort((a, b) => a.localeCompare(b)),
      center,
      neighborhoodName: inferSanAntonioNeighborhood(center),
      boundary: closedBoundary,
    });
  }

  cells.sort((a, b) => b.householdCount - a.householdCount || a.h3Index.localeCompare(b.h3Index));
  return cells;
}

/**
 * Converts aggregated H3 cells into a GeoJSON Polygon FeatureCollection for Mapbox GL.
 */
export function h3CellsToGeoJson(cells: readonly AggregatedH3Cell[]): H3HexFeatureCollection {
  return {
    type: "FeatureCollection",
    features: cells.map((cell) => ({
      type: "Feature",
      id: cell.h3Index,
      properties: {
        h3Index: cell.h3Index,
        householdCount: cell.householdCount,
        neighborhoodName: cell.neighborhoodName,
        districtsSummary:
          cell.districts.length <= 2
            ? cell.districts.join(", ")
            : `${cell.districts.slice(0, 2).join(", ")} +${cell.districts.length - 2}`,
      },
      geometry: {
        type: "Polygon",
        coordinates: [cell.boundary],
      },
    })),
  };
}

/**
 * Converts aggregated H3 cells into a GeoJSON Point FeatureCollection at hex centroids
 * for rendering household count labels.
 */
export function h3CellsToLabelPointsGeoJson(
  cells: readonly AggregatedH3Cell[],
): H3LabelFeatureCollection {
  return {
    type: "FeatureCollection",
    features: cells.map((cell) => ({
      type: "Feature",
      id: cell.h3Index,
      properties: {
        h3Index: cell.h3Index,
        householdCount: cell.householdCount,
      },
      geometry: {
        type: "Point",
        coordinates: [cell.center.lng, cell.center.lat],
      },
    })),
  };
}
