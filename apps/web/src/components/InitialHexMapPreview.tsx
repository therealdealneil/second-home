"use client";

import type { AggregatedH3Cell } from "@second-home/shared";
import { useState } from "react";
import { SanAntonioHexMap } from "./SanAntonioHexMap";

type InitialHexMapPreviewProps = {
  initialCells: readonly AggregatedH3Cell[];
  source: "live" | "preview";
  error?: string;
};

export function InitialHexMapPreview({ initialCells, source, error }: InitialHexMapPreviewProps) {
  const [selectedHexId, setSelectedHexId] = useState<string | null>(
    initialCells[0]?.h3Index ?? null,
  );
  const selectedCell = initialCells.find((cell) => cell.h3Index === selectedHexId) ?? null;

  return (
    <section className="grid flex-1 gap-4 lg:grid-cols-[1fr_340px]">
      <div className="min-h-[460px] lg:min-h-[600px]">
        <SanAntonioHexMap
          cells={initialCells}
          selectedHexId={selectedHexId}
          onSelectHex={(cell) => setSelectedHexId(cell.h3Index)}
        />
      </div>

      <aside className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-800">
              {source === "live" ? "Live San Antonio Clusters" : "Sample Preview Data"}
            </span>
            <span className="text-xs text-slate-500">H3 Res-7</span>
          </div>

          {error ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {error}
            </p>
          ) : selectedCell ? (
            <div className="space-y-2 rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Selected Cluster
              </p>
              <p className="text-lg font-semibold text-slate-900">
                {selectedCell.householdCount} households near {selectedCell.neighborhoodName}
              </p>
              <p className="text-sm text-slate-600">
                Origins represented:{" "}
                {selectedCell.districts.length > 0
                  ? selectedCell.districts.join(", ")
                  : "District breakdown unavailable or suppressed"}
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-600">
              Tap any hexagon on the map to inspect k-anonymous neighborhood counts.
            </p>
          )}
        </div>

        <p className="text-xs leading-relaxed text-slate-500">
          Privacy-first preview: web maps only display aggregated H3 hexagons with at least 2
          households per cell. Individual names and pins stay mobile-only.
        </p>
      </aside>
    </section>
  );
}
