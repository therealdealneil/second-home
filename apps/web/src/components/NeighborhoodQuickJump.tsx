"use client";

import { SAN_ANTONIO_DEFAULT_CENTER, SAN_ANTONIO_NEIGHBORHOODS } from "@second-home/shared";

type NeighborhoodQuickJumpProps = {
  activeNeighborhood: string | null;
  onJump: (target: { name: string | null; lat: number; lng: number; zoom: number }) => void;
};

const COMPACT_NEIGHBORHOOD_LABELS: Readonly<Record<string, string>> = {
  "Northwest San Antonio": "NW San Antonio",
};

export function NeighborhoodQuickJump({ activeNeighborhood, onJump }: NeighborhoodQuickJumpProps) {
  return (
    <div
      className="flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-lg border border-light-outline-variant bg-light-surface-container-low p-3 md:flex-wrap md:overflow-visible md:px-4 md:py-3"
      aria-label="San Antonio neighborhoods"
    >
      <span className="shrink-0 whitespace-nowrap pr-1 font-label text-label-md text-light-on-surface-variant">
        Jump to:
      </span>
      <button
        type="button"
        aria-pressed={activeNeighborhood === null}
        onClick={() =>
          onJump({
            name: null,
            lat: SAN_ANTONIO_DEFAULT_CENTER.lat,
            lng: SAN_ANTONIO_DEFAULT_CENTER.lng,
            zoom: 10.5,
          })
        }
        className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-3 py-2 font-label text-label-md transition-colors duration-120 md:min-h-0 md:py-1 ${
          activeNeighborhood === null
            ? "bg-light-primary text-light-on-primary"
            : "border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container"
        }`}
      >
        All San Antonio
      </button>
      {SAN_ANTONIO_NEIGHBORHOODS.map((area) => {
        const isActive = activeNeighborhood === area.name;
        const label = COMPACT_NEIGHBORHOOD_LABELS[area.name] ?? area.name;
        return (
          <button
            key={area.name}
            type="button"
            aria-pressed={isActive}
            onClick={() =>
              onJump({
                name: area.name,
                lat: area.lat,
                lng: area.lng,
                zoom: 12.2,
              })
            }
            className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-3 py-2 font-label text-label-md transition-colors duration-120 md:min-h-0 md:py-1 ${
              isActive
                ? "bg-light-primary text-light-on-primary"
                : "border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container"
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
