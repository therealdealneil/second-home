"use client";

import { searchGujaratLocations, type GujaratLocation } from "@second-home/shared";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { getPopularGujaratOrigins } from "@/lib/explorerHelpers";

type GujaratOriginPickerProps = {
  selectedOrigin: GujaratLocation | null;
  onSelectOrigin: (origin: GujaratLocation | null) => void;
};

export function GujaratOriginPicker({ selectedOrigin, onSelectOrigin }: GujaratOriginPickerProps) {
  const inputId = useId();
  const listboxId = useId();
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const popularOrigins = useMemo(() => getPopularGujaratOrigins(), []);
  const results = useMemo(() => searchGujaratLocations(query, 12), [query]);

  useEffect(() => {
    if (!isOpen) return;
    const activeOption = results[activeIndex];
    if (!activeOption) return;
    document.getElementById(`${listboxId}-${activeOption.id}`)?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex, isOpen, listboxId, results]);

  const handleSelect = (location: GujaratLocation | null) => {
    onSelectOrigin(location);
    setQuery("");
    setIsOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (results.length === 0 ? 0 : (prev + 1) % results.length));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) =>
        results.length === 0 ? 0 : (prev - 1 + results.length) % results.length,
      );
      return;
    }
    if (event.key === "Enter" && isOpen && results[activeIndex]) {
      event.preventDefault();
      handleSelect(results[activeIndex]);
      return;
    }
    if (event.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget)) {
          setIsOpen(false);
        }
      }}
      className="space-y-3 rounded-lg border border-light-outline-variant bg-light-surface-container-low p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-surface"
        >
          <span
            className="material-symbols-outlined text-[18px] text-light-primary"
            aria-hidden="true"
          >
            search
          </span>
          Where in Gujarat is home?
        </label>
        {selectedOrigin ? (
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="font-label text-label-sm text-light-primary transition-colors duration-120 hover:text-light-primary-container hover:underline"
          >
            Show All Gujarat
          </button>
        ) : null}
      </div>

      <div className="relative">
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && results[activeIndex] ? `${listboxId}-${results[activeIndex].id}` : undefined
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIsOpen(true);
            setActiveIndex(0);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={
            selectedOrigin
              ? `Selected: ${selectedOrigin.displayName} (search to switch)`
              : "Search city, taluka, or neighborhood (e.g. Navrangpura, Alkapuri, Vesu)"
          }
          className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-3.5 py-2.5 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-primary focus:outline-none focus:ring-2 focus:ring-light-primary/20"
        />

        {isOpen ? (
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Gujarat hometown suggestions"
            className="absolute z-20 mt-1.5 max-h-64 w-full overflow-auto rounded-md border border-light-outline-variant bg-light-surface-container-lowest py-1 shadow-lg"
          >
            {results.length === 0 ? (
              <li className="px-3.5 py-2.5 font-body text-body-md text-light-on-surface-variant">
                No matching Gujarat locations found.
              </li>
            ) : (
              results.map((loc, index) => {
                const isActive = index === activeIndex;
                const isSelected = selectedOrigin?.id === loc.id;
                return (
                  <li
                    key={loc.id}
                    id={`${listboxId}-${loc.id}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelect(loc);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={`flex cursor-pointer items-center justify-between px-3.5 py-2 font-body text-body-md transition-colors duration-120 ${
                      isActive
                        ? "bg-light-surface-container text-light-on-surface"
                        : "text-light-on-surface hover:bg-light-surface-container-low"
                    }`}
                  >
                    <span className="font-semibold">{loc.displayName}</span>
                    <span className="rounded-full bg-light-surface-container-high px-2.5 py-0.5 font-label text-[11px] capitalize text-light-on-surface-variant">
                      {loc.type}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="Popular Gujarat origins">
        <button
          type="button"
          onClick={() => handleSelect(null)}
          className={`rounded-full px-3.5 py-1 font-label text-label-sm transition-colors duration-120 ${
            selectedOrigin === null
              ? "bg-light-primary text-light-on-primary"
              : "border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container"
          }`}
        >
          All Gujarat
        </button>
        {popularOrigins.map((loc) => {
          const active = selectedOrigin?.id === loc.id;
          return (
            <button
              key={loc.id}
              type="button"
              onClick={() => handleSelect(loc)}
              className={`rounded-full px-3.5 py-1 font-label text-label-sm transition-colors duration-120 ${
                active
                  ? "bg-light-primary text-light-on-primary"
                  : "border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container"
              }`}
            >
              {loc.name}
            </button>
          );
        })}
      </div>

      {selectedOrigin && selectedOrigin.type !== "district" ? (
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Showing San Antonio clusters for{" "}
          <span className="font-semibold text-light-on-surface">{selectedOrigin.district}</span>{" "}
          district while preserving{" "}
          <span className="font-semibold text-light-on-surface">{selectedOrigin.displayName}</span>{" "}
          for your mobile pin.
        </p>
      ) : null}
    </div>
  );
}
