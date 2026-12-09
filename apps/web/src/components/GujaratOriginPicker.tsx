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
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-semibold text-slate-900">
          Where in Gujarat is home?
        </label>
        {selectedOrigin ? (
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="text-xs font-medium text-orange-700 hover:text-orange-900 hover:underline"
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
          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-200"
        />

        {isOpen ? (
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Gujarat hometown suggestions"
            className="absolute z-20 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
          >
            {results.length === 0 ? (
              <li className="px-3.5 py-2.5 text-sm text-slate-500">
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
                    className={`flex cursor-pointer items-center justify-between px-3.5 py-2 text-sm ${
                      isActive ? "bg-orange-50 text-orange-950" : "text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    <span className="font-medium">{loc.displayName}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] capitalize text-slate-600">
                      {loc.type}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5" aria-label="Popular Gujarat origins">
        <button
          type="button"
          onClick={() => handleSelect(null)}
          className={`rounded-full px-3 py-1 text-xs font-medium transition ${
            selectedOrigin === null
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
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
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                active
                  ? "bg-orange-600 text-white"
                  : "bg-orange-50 text-orange-900 hover:bg-orange-100"
              }`}
            >
              {loc.name}
            </button>
          );
        })}
      </div>

      {selectedOrigin && selectedOrigin.type !== "district" ? (
        <p className="text-xs text-slate-600">
          Showing San Antonio clusters for{" "}
          <span className="font-medium text-slate-800">{selectedOrigin.district}</span> district
          while preserving{" "}
          <span className="font-medium text-slate-800">{selectedOrigin.displayName}</span> for your
          mobile pin.
        </p>
      ) : null}
    </div>
  );
}
