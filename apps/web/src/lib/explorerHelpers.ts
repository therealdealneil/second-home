import {
  getGujaratLocationById,
  type AggregatedH3Cell,
  type GujaratLocation,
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

/**
 * Formats the primary headline for an aggregated H3 hex cluster, matching Flow A
 * copy (e.g., "9 households from Vadodara live near Stone Oak").
 */
export function formatHexClusterHeadline(
  cell: AggregatedH3Cell,
  selectedOrigin: GujaratLocation | null,
): string {
  const noun = cell.householdCount === 1 ? "household" : "households";
  if (selectedOrigin) {
    return `${cell.householdCount} ${noun} from ${selectedOrigin.district} live near ${cell.neighborhoodName}`;
  }
  if (cell.districts.length === 1 && cell.districts[0]) {
    return `${cell.householdCount} ${noun} from ${cell.districts[0]} live near ${cell.neighborhoodName}`;
  }
  return `${cell.householdCount} ${noun} from ${cell.districts.length} Gujarat districts live near ${cell.neighborhoodName}`;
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
