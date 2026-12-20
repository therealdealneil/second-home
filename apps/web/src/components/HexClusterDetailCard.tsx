"use client";

import {
  MIN_HOUSEHOLDS_PER_HEX,
  type AggregatedH3Cell,
  type GujaratLocation,
} from "@second-home/shared";
import Link from "next/link";
import { formatHexClusterHeadline, summarizeVisibleClusters } from "@/lib/explorerHelpers";

type HexClusterDetailCardProps = {
  cells: readonly AggregatedH3Cell[];
  selectedCell: AggregatedH3Cell | null;
  selectedOrigin: GujaratLocation | null;
  source: "live" | "preview";
  isLoading: boolean;
  error?: string;
  onResetToAllGujarat: () => void;
  onOpenHandoff?: () => void;
};

export function HexClusterDetailCard({
  cells,
  selectedCell,
  selectedOrigin,
  source,
  isLoading,
  error,
  onResetToAllGujarat,
  onOpenHandoff,
}: HexClusterDetailCardProps) {
  const summary = summarizeVisibleClusters(cells);

  return (
    <aside className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-800">
            {source === "live" ? "Live San Antonio Clusters" : "Sample Preview Data"}
          </span>
          <span className="text-xs font-medium text-slate-500">
            {isLoading
              ? "Updating..."
              : `${summary.clusterCount} hexes · ${summary.totalHouseholds} homes`}
          </span>
        </div>

        {error ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {error}
          </div>
        ) : null}

        {!error && cells.length === 0 && !isLoading ? (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-900">
              No ≥ {MIN_HOUSEHOLDS_PER_HEX}-household clusters yet
              {selectedOrigin ? ` for ${selectedOrigin.district}` : ""}
            </p>
            <p className="text-xs leading-relaxed text-slate-600">
              To protect privacy, web hexagons stay hidden until at least {MIN_HOUSEHOLDS_PER_HEX}{" "}
              households from that district join the same San Antonio area.
            </p>
            {selectedOrigin ? (
              <button
                type="button"
                onClick={onResetToAllGujarat}
                className="inline-flex items-center rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Explore All Gujarat
              </button>
            ) : null}
          </div>
        ) : null}

        {selectedCell ? (
          <div className="space-y-2 rounded-xl border border-orange-100 bg-orange-50/60 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-orange-700">
              Selected H3 Cluster
            </p>
            <p className="text-base font-semibold leading-snug text-slate-900">
              {formatHexClusterHeadline(selectedCell, selectedOrigin)}
            </p>
            <p className="text-xs text-slate-600">
              Districts represented: {selectedCell.districts.join(", ")}
            </p>
          </div>
        ) : cells.length > 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
            Tap any orange hexagon on the map to inspect k-anonymous household counts.
          </p>
        ) : null}

        {summary.topNeighborhoods.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Top San Antonio Areas
            </p>
            <ul className="space-y-1.5">
              {summary.topNeighborhoods.map((item) => (
                <li
                  key={item.name}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs"
                >
                  <span className="font-medium text-slate-800">{item.name}</span>
                  <span className="font-semibold text-slate-900">{item.count} households</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="space-y-3 border-t border-slate-100 pt-4">
        {onOpenHandoff ? (
          <button
            type="button"
            onClick={onOpenHandoff}
            className="w-full rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700"
          >
            See Who&apos;s Near Me
          </button>
        ) : null}
        <Link
          href="/waitlist"
          className="block text-center text-xs font-medium text-slate-600 transition hover:text-orange-700 hover:underline"
        >
          Live outside San Antonio? Join the expansion waitlist →
        </Link>
        <p className="text-xs leading-relaxed text-slate-500">
          Read-only preview: web maps show aggregated H3 cells (≥ {MIN_HOUSEHOLDS_PER_HEX}{" "}
          households) only. Account creation and neighbor pins require hardware GPS on the mobile
          app.
        </p>
      </div>
    </aside>
  );
}
