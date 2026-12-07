"use client";

import { SAN_ANTONIO_DEFAULT_CENTER, SAN_ANTONIO_NEIGHBORHOODS } from "@second-home/shared";

type NeighborhoodQuickJumpProps = {
  activeNeighborhood: string | null;
  onJump: (target: { name: string | null; lat: number; lng: number; zoom: number }) => void;
};

export function NeighborhoodQuickJump({ activeNeighborhood, onJump }: NeighborhoodQuickJumpProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="San Antonio neighborhoods">
      <span className="mr-1 text-xs font-medium text-slate-500">Jump to:</span>
      <button
        type="button"
        onClick={() =>
          onJump({
            name: null,
            lat: SAN_ANTONIO_DEFAULT_CENTER.lat,
            lng: SAN_ANTONIO_DEFAULT_CENTER.lng,
            zoom: 10.5,
          })
        }
        className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
          activeNeighborhood === null
            ? "bg-slate-900 text-white"
            : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
        }`}
      >
        All San Antonio
      </button>
      {SAN_ANTONIO_NEIGHBORHOODS.map((area) => {
        const isActive = activeNeighborhood === area.name;
        return (
          <button
            key={area.name}
            type="button"
            onClick={() =>
              onJump({
                name: area.name,
                lat: area.lat,
                lng: area.lng,
                zoom: 12.2,
              })
            }
            className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
              isActive
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            {area.name}
          </button>
        );
      })}
    </div>
  );
}
