"use client";

import {
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_CATEGORY_META,
  type CommunityPin,
  type CommunityPinCategory,
} from "@second-home/shared";

type CommunityPinsPanelProps = {
  pins: readonly CommunityPin[];
  selectedPin: CommunityPin | null;
  activeCategory: CommunityPinCategory | null;
  source: "live" | "preview";
  isLoading: boolean;
  error?: string;
  onSelectCategory: (category: CommunityPinCategory | null) => void;
  onSelectPin: (pin: CommunityPin) => void;
  onOpenHandoff: () => void;
};

export function CommunityPinsPanel({
  pins,
  selectedPin,
  activeCategory,
  source,
  isLoading,
  error,
  onSelectCategory,
  onSelectPin,
  onOpenHandoff,
}: CommunityPinsPanelProps) {
  return (
    <aside className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Taste of Home · San Antonio
          </p>
          <h2 className="text-base font-bold text-slate-900">Trusted Gujarati Community Spots</h2>
        </div>
        {source === "preview" ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Sample Preview
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter spots by category">
        <button
          type="button"
          aria-pressed={activeCategory === null}
          onClick={() => onSelectCategory(null)}
          className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
            activeCategory === null
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          {activeCategory === null ? `All (${pins.length})` : "All"}
        </button>
        {COMMUNITY_PIN_CATEGORIES.map((category) => {
          const meta = COMMUNITY_PIN_CATEGORY_META[category];
          const isSelected = activeCategory === category;
          return (
            <button
              key={category}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectCategory(isSelected ? null : category)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                isSelected
                  ? "bg-teal-700 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: isSelected ? "#ffffff" : meta.color }}
              />
              {meta.shortLabel}
            </button>
          );
        })}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          {error}
        </div>
      ) : null}

      {isLoading ? (
        <div role="status" aria-busy="true" className="space-y-2">
          <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
        </div>
      ) : null}

      {!isLoading && selectedPin ? (
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
              style={{ backgroundColor: COMMUNITY_PIN_CATEGORY_META[selectedPin.category].color }}
            >
              {COMMUNITY_PIN_CATEGORY_META[selectedPin.category].label}
            </span>
            <span className="text-xs font-semibold text-teal-900">
              {selectedPin.endorsementCount} neighbors trust
            </span>
          </div>
          <h3 className="mt-2 text-sm font-bold text-slate-900">{selectedPin.name}</h3>
          <p className="text-xs font-medium text-slate-600">
            {selectedPin.neighborhoodName}
            {selectedPin.addressLine ? ` · ${selectedPin.addressLine}` : ""}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-slate-700">{selectedPin.notes}</p>
        </div>
      ) : null}

      {!isLoading && pins.length === 0 && !error ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          No spots in this category yet. Verified San Antonio neighbors can add spots in the mobile
          app.
        </div>
      ) : null}

      {!isLoading && pins.length > 0 ? (
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
          {pins.map((pin) => {
            const isSelected = selectedPin?.id === pin.id;
            const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
            return (
              <button
                key={pin.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectPin(pin)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  isSelected
                    ? "border-teal-600 bg-teal-50"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate text-xs font-semibold text-slate-900">
                      {pin.name}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-slate-500">
                    {meta.shortLabel} · {pin.neighborhoodName}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  {pin.endorsementCount}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <button
        type="button"
        onClick={onOpenHandoff}
        className="mt-auto w-full rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-800"
      >
        Pin a Spot in the Mobile App
      </button>
    </aside>
  );
}
