"use client";

import {
  MIN_HOUSEHOLDS_PER_HEX,
  type AggregatedH3Cell,
  type GujaratLocation,
} from "@second-home/shared";
import Link from "next/link";
import {
  formatNeighborhoodHeadline,
  summarizeVisibleClusters,
  type NeighborhoodSummary,
} from "@/lib/explorerHelpers";

type HexClusterDetailCardProps = {
  cells: readonly AggregatedH3Cell[];
  neighborhoods: readonly NeighborhoodSummary[];
  selectedNeighborhood: NeighborhoodSummary | null;
  selectedOrigin: GujaratLocation | null;
  source: "live" | "preview";
  isLoading: boolean;
  error?: string;
  onResetToAllGujarat: () => void;
  onSelectNeighborhood?: (neighborhoodName: string) => void;
  onOpenHandoff?: () => void;
  onOpenWaitlist?: () => void;
};

export function HexClusterDetailCard({
  cells,
  neighborhoods,
  selectedNeighborhood,
  selectedOrigin,
  source,
  isLoading,
  error,
  onResetToAllGujarat,
  onSelectNeighborhood,
  onOpenHandoff,
  onOpenWaitlist,
}: HexClusterDetailCardProps) {
  const summary = summarizeVisibleClusters(cells);
  const areaCount = neighborhoods.length;
  const areaLabel = areaCount === 1 ? "neighborhood" : "neighborhoods";
  const homeLabel = summary.totalHouseholds === 1 ? "home" : "homes";

  return (
    <div className="flex flex-1 flex-col justify-between gap-6">
      <div className="flex flex-col gap-4">
        <div
          className={`flex items-center gap-2 ${source === "preview" ? "justify-between" : "justify-end"}`}
        >
          {source === "preview" ? (
            <span className="rounded-full bg-light-surface-container px-3 py-1 font-label text-label-sm text-light-tertiary">
              Demo data
            </span>
          ) : null}
          <span className="font-mono text-mono-md tabular-nums text-light-on-surface-variant">
            {isLoading
              ? "Updating..."
              : `${areaCount} ${areaLabel} · ${summary.totalHouseholds} ${homeLabel}`}
          </span>
        </div>

        {error ? (
          <div className="rounded-md border border-light-error/30 bg-light-error-container p-3 font-body text-body-sm text-light-on-error-container">
            {error}
          </div>
        ) : null}

        {!error && cells.length === 0 && !isLoading ? (
          <div className="space-y-3 rounded-md border border-light-outline-variant bg-light-surface-container-low p-4">
            <p className="font-headline text-title-lg text-light-on-surface">
              Not enough families in one area yet
              {selectedOrigin ? ` for ${selectedOrigin.district}` : ""}
            </p>
            <p className="font-body text-body-sm leading-relaxed text-light-on-surface-variant">
              For privacy, areas appear on the map once at least {MIN_HOUSEHOLDS_PER_HEX} families
              from that district join nearby.
            </p>
            {selectedOrigin ? (
              <button
                type="button"
                onClick={onResetToAllGujarat}
                className="inline-flex items-center rounded-full bg-light-primary px-4 py-1.5 font-label text-label-sm text-light-on-primary transition-colors duration-120 hover:bg-light-primary-container"
              >
                Explore All Gujarat
              </button>
            ) : null}
          </div>
        ) : null}

        {selectedNeighborhood ? (
          <article className="flex flex-col gap-1.5 rounded-md border border-light-outline-variant bg-light-surface-container-low p-4">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-primary">
              Selected Neighborhood
            </span>
            <h3 className="font-headline text-title-lg leading-snug text-light-on-surface">
              {formatNeighborhoodHeadline(selectedNeighborhood, selectedOrigin)}
            </h3>
            {selectedNeighborhood.districts.length > 0 ? (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Districts represented: {selectedNeighborhood.districts.join(", ")}
              </p>
            ) : null}
          </article>
        ) : neighborhoods.length > 0 ? (
          <p className="rounded-md border border-light-outline-variant bg-light-surface-container-low p-4 font-body text-body-sm text-light-on-surface-variant">
            Tap any neighborhood bubble on the map to see how many families live nearby.
          </p>
        ) : null}

        {summary.topNeighborhoods.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h4 className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">
              Top San Antonio Areas
            </h4>
            <div className="flex flex-col gap-1.5">
              {summary.topNeighborhoods.map((item) => {
                const isSelectedArea = selectedNeighborhood?.name === item.name;
                return (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => onSelectNeighborhood?.(item.name)}
                    className={`flex w-full items-center justify-between gap-4 rounded-md border px-4 py-2.5 text-left transition-colors duration-120 ${
                      isSelectedArea
                        ? "border-light-primary border-l-4 border-l-light-primary bg-light-primary/8 pl-3"
                        : "border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container"
                    }`}
                  >
                    <span
                      className={`font-body text-title-md text-light-on-surface ${
                        isSelectedArea ? "font-semibold" : ""
                      }`}
                    >
                      {item.name}
                    </span>
                    <span className="font-mono text-mono-md tabular-nums text-light-primary">
                      {item.count} households
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2.5 border-t border-light-outline-variant pt-4">
        {onOpenHandoff ? (
          <button
            type="button"
            onClick={onOpenHandoff}
            className="inline-flex w-full items-center justify-center rounded-full bg-light-primary px-6 py-3 font-label text-label-lg text-light-on-primary transition-colors duration-120 ease-out hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
          >
            See Who&apos;s Near Me
          </button>
        ) : null}

        {onOpenWaitlist ? (
          <button
            type="button"
            onClick={onOpenWaitlist}
            className="text-center font-label text-label-md text-light-primary transition-colors duration-120 hover:underline"
          >
            Live outside San Antonio? Join the expansion waitlist →
          </button>
        ) : (
          <Link
            href="/waitlist"
            className="text-center font-label text-label-md text-light-primary transition-colors duration-120 hover:underline"
          >
            Live outside San Antonio? Join the expansion waitlist →
          </Link>
        )}

        <p className="font-body text-body-sm leading-relaxed text-light-on-surface-variant">
          Privacy-first preview: web maps show grouped neighborhood areas ({MIN_HOUSEHOLDS_PER_HEX}+
          families) only. Use the mobile app to verify your location and connect with neighbors.
        </p>
      </div>
    </div>
  );
}
