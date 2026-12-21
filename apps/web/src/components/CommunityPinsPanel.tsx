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
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-light-secondary-container px-3 py-1 font-label text-label-sm text-light-on-secondary-container">
            {source === "live" ? "Curated Cultural Spots" : "Sample Preview Spots"}
          </span>
          <span className="font-mono text-mono-md tabular-nums text-light-on-surface-variant">
            {pins.length} local spots
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter spots by category">
          <button
            type="button"
            aria-pressed={activeCategory === null}
            onClick={() => onSelectCategory(null)}
            className={`rounded-full px-3 py-1 font-label text-label-sm transition-colors duration-120 ${
              activeCategory === null
                ? "bg-light-secondary text-light-on-secondary"
                : "border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container"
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
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-label-sm transition-colors duration-120 ${
                  isSelected
                    ? "bg-light-secondary text-light-on-secondary"
                    : "border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container"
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
            className="rounded-md border border-light-error/30 bg-light-error-container p-3 font-body text-body-sm text-light-on-error-container"
          >
            {error}
          </div>
        ) : null}

        {isLoading ? (
          <div role="status" aria-busy="true" className="space-y-2">
            <div className="h-20 animate-pulse rounded-md bg-light-surface-container" />
            <div className="h-14 animate-pulse rounded-md bg-light-surface-container" />
          </div>
        ) : null}

        {!isLoading && selectedPin ? (
          <article className="rounded-md border border-light-secondary/40 bg-light-secondary-container/45 p-4">
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-label text-[11px] text-white"
                style={{ backgroundColor: COMMUNITY_PIN_CATEGORY_META[selectedPin.category].color }}
              >
                {COMMUNITY_PIN_CATEGORY_META[selectedPin.category].label}
              </span>
              <span className="font-mono text-mono-md tabular-nums text-light-on-secondary-container">
                {selectedPin.endorsementCount} trust
              </span>
            </div>
            <h3 className="mt-2 font-headline text-title-lg text-light-on-surface">
              {selectedPin.name}
            </h3>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {selectedPin.neighborhoodName}
              {selectedPin.addressLine ? ` · ${selectedPin.addressLine}` : ""}
            </p>
            <p className="mt-1.5 font-body text-body-sm leading-relaxed text-light-on-surface">
              {selectedPin.notes}
            </p>
          </article>
        ) : null}

        {!isLoading && pins.length === 0 && !error ? (
          <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low p-3 font-body text-body-sm text-light-on-surface-variant">
            No spots in this category yet. Verified San Antonio neighbors can add spots in the
            mobile app.
          </div>
        ) : null}

        {!isLoading && pins.length > 0 ? (
          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {pins.map((pin) => {
              const isSelected = selectedPin?.id === pin.id;
              const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
              return (
                <button
                  key={pin.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectPin(pin)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md border px-3.5 py-2.5 text-left transition-colors duration-120 ${
                    isSelected
                      ? "border-light-secondary bg-light-secondary-container/40"
                      : "border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span className="truncate font-body text-title-md text-light-on-surface">
                        {pin.name}
                      </span>
                    </div>
                    <p className="truncate font-body text-body-sm text-light-on-surface-variant">
                      {pin.neighborhoodName} · {meta.shortLabel}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-mono-md tabular-nums text-light-secondary">
                    {pin.endorsementCount}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onOpenHandoff}
        className="w-full rounded-full bg-light-secondary px-6 py-3 font-label text-label-lg text-light-on-secondary transition-colors duration-120 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
      >
        Pin a Spot in the Mobile App
      </button>
    </div>
  );
}
