import {
  getGujaratLocationById,
  type AggregatedH3Cell,
  type GujaratDistrict,
  type GujaratLocation,
  type LatLng,
} from "@second-home/shared";

export const POPULAR_GUJARAT_ORIGIN_IDS = [
  "ahmedabad-city",
  "vadodara-city",
  "surat-city",
  "anand-city",
  "rajkot-city",
] as const;

export function getPopularGujaratOrigins(): GujaratLocation[] {
  return POPULAR_GUJARAT_ORIGIN_IDS.map((id) => getGujaratLocationById(id)).filter(
    (loc): loc is GujaratLocation => loc !== undefined,
  );
}

function formatAreaHeadline(params: {
  count: number;
  areaName: string;
  districts: readonly GujaratDistrict[];
  selectedOrigin: GujaratLocation | null;
}): string {
  const noun = params.count === 1 ? "household" : "households";
  if (params.selectedOrigin) {
    return `${params.count} ${noun} from ${params.selectedOrigin.district} live near ${params.areaName}`;
  }
  if (params.districts.length === 0) {
    return `${params.count} ${noun} from multiple Gujarat districts live near ${params.areaName}`;
  }
  if (params.districts.length === 1 && params.districts[0]) {
    return `${params.count} ${noun} from ${params.districts[0]} live near ${params.areaName}`;
  }
  return `${params.count} ${noun} from ${params.districts.length} Gujarat districts live near ${params.areaName}`;
}

/**
 * Formats the primary headline for an aggregated H3 hex cluster, matching Flow A
 * copy (e.g., "9 households from Vadodara live near Stone Oak").
 */
export function formatHexClusterHeadline(
  cell: AggregatedH3Cell,
  selectedOrigin: GujaratLocation | null,
): string {
  return formatAreaHeadline({
    count: cell.householdCount,
    areaName: cell.neighborhoodName,
    districts: cell.districts,
    selectedOrigin,
  });
}

export type NeighborhoodSummary = {
  name: string;
  householdCount: number;
  hexCount: number;
  districts: GujaratDistrict[];
  center: LatLng;
};

/**
 * Rolls up k-anonymous H3 cells into intuitive San Antonio neighborhood summaries
 * with household-weighted centroids for proportional neighborhood map bubbles.
 */
export function aggregateNeighborhoodSummaries(
  cells: readonly AggregatedH3Cell[],
): NeighborhoodSummary[] {
  const buckets = new Map<
    string,
    {
      householdCount: number;
      hexCount: number;
      districts: Set<GujaratDistrict>;
      weightedLat: number;
      weightedLng: number;
    }
  >();

  for (const cell of cells) {
    if (!Number.isFinite(cell.householdCount) || cell.householdCount <= 0) {
      continue;
    }
    const existing = buckets.get(cell.neighborhoodName);
    if (existing) {
      existing.householdCount += cell.householdCount;
      existing.hexCount += 1;
      existing.weightedLat += cell.center.lat * cell.householdCount;
      existing.weightedLng += cell.center.lng * cell.householdCount;
      for (const d of cell.districts) {
        existing.districts.add(d);
      }
    } else {
      buckets.set(cell.neighborhoodName, {
        householdCount: cell.householdCount,
        hexCount: 1,
        districts: new Set(cell.districts),
        weightedLat: cell.center.lat * cell.householdCount,
        weightedLng: cell.center.lng * cell.householdCount,
      });
    }
  }

  return [...buckets.entries()]
    .map(([name, bucket]) => ({
      name,
      householdCount: bucket.householdCount,
      hexCount: bucket.hexCount,
      districts: [...bucket.districts].sort((a, b) => a.localeCompare(b)),
      center: {
        lat: Number((bucket.weightedLat / bucket.householdCount).toFixed(6)),
        lng: Number((bucket.weightedLng / bucket.householdCount).toFixed(6)),
      },
    }))
    .sort((a, b) => b.householdCount - a.householdCount || a.name.localeCompare(b.name));
}

/**
 * Formats the primary headline for a San Antonio neighborhood summary.
 */
export function formatNeighborhoodHeadline(
  neighborhood: NeighborhoodSummary,
  selectedOrigin: GujaratLocation | null,
): string {
  return formatAreaHeadline({
    count: neighborhood.householdCount,
    areaName: neighborhood.name,
    districts: neighborhood.districts,
    selectedOrigin,
  });
}

export type VisibleClusterSummary = {
  totalHouseholds: number;
  clusterCount: number;
  topNeighborhoods: Array<{ name: string; count: number }>;
};

/**
 * Computes aggregate metrics across all currently visible k-anonymous H3 cells.
 */
export function summarizeVisibleClusters(
  cells: readonly AggregatedH3Cell[],
): VisibleClusterSummary {
  let totalHouseholds = 0;
  const byNeighborhood = new Map<string, number>();

  for (const cell of cells) {
    totalHouseholds += cell.householdCount;
    byNeighborhood.set(
      cell.neighborhoodName,
      (byNeighborhood.get(cell.neighborhoodName) ?? 0) + cell.householdCount,
    );
  }

  const topNeighborhoods = [...byNeighborhood.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 4);

  return {
    totalHouseholds,
    clusterCount: cells.length,
    topNeighborhoods,
  };
}
