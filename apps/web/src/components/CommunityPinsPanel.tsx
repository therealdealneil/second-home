"use client";

import {
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_CATEGORY_META,
  type CommunityPin,
  type CommunityPinCategory,
} from "@second-home/shared";
import { useEffect, useRef } from "react";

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
  const selectedRowRef = useRef<HTMLDivElement | null>(null);
  const selectedPinId = selectedPin?.id ?? null;

  useEffect(() => {
    if (!selectedPinId || isLoading) {
      return;
    }
    selectedRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [isLoading, selectedPinId]);

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="flex flex-col gap-3">
        <div
          className={`flex items-center gap-2 ${source === "preview" ? "justify-between" : "justify-end"}`}
        >
          {source === "preview" ? (
            <span className="rounded-full bg-light-secondary-container px-3 py-1 font-label text-label-sm text-light-on-secondary-container">
              Demo spots
            </span>
          ) : null}
          <span className="font-mono text-mono-md tabular-nums text-light-on-surface-variant">
            {pins.length} local {pins.length === 1 ? "spot" : "spots"}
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

        {!isLoading && pins.length === 0 && !error ? (
          <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low p-3 font-body text-body-sm text-light-on-surface-variant">
            No spots in this category yet. Verified San Antonio neighbors can add spots in the
            mobile app.
          </div>
        ) : null}

        {!isLoading && pins.length > 0 ? (
          <div className="space-y-2 lg:max-h-[420px] lg:overflow-y-auto lg:pr-1">
            {pins.map((pin) => {
              const isSelected = selectedPin?.id === pin.id;
              const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
              const endorsementLabel =
                pin.endorsementCount === 1
                  ? "1 neighbor endorsement"
                  : `${pin.endorsementCount} neighbor endorsements`;
              return (
                <div
                  key={pin.id}
                  ref={isSelected ? selectedRowRef : null}
                  className={`rounded-md border transition-colors duration-120 ${
                    isSelected
                      ? "border-light-secondary bg-light-secondary-container/35"
                      : "border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => onSelectPin(pin)}
                    className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-light-secondary"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.color }}
                          aria-hidden="true"
                        />
                        <span className="font-body text-title-md leading-snug text-light-on-surface">
                          {pin.name}
                        </span>
                      </div>
                      <p className="mt-0.5 font-body text-body-sm text-light-on-surface-variant">
                        {pin.neighborhoodName} · {meta.shortLabel}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-light-surface-container-lowest px-2.5 py-0.5 font-label text-[11px] tabular-nums text-light-secondary">
                      {pin.endorsementCount} endorsed
                    </span>
                  </button>

                  {isSelected ? (
                    <div className="space-y-2 border-t border-light-secondary/25 px-3.5 pb-3.5 pt-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center rounded-full px-2.5 py-0.5 font-label text-[11px] text-white"
                          style={{ backgroundColor: meta.color }}
                        >
                          {meta.label}
                        </span>
                        <span className="font-body text-body-sm text-light-on-secondary-container">
                          {endorsementLabel}
                        </span>
                      </div>
                      {pin.addressLine ? (
                        <p className="font-body text-body-sm text-light-on-surface-variant">
                          {pin.addressLine}
                        </p>
                      ) : null}
                      <p className="font-body text-body-sm leading-relaxed text-light-on-surface">
                        {pin.notes}
                      </p>
                    </div>
                  ) : null}
                </div>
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
