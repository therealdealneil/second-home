"use client";

import {
  parseOriginDeepLinkParam,
  type AggregatedH3Cell,
  type CommunityPin,
  type CommunityPinCategory,
  type GujaratLocation,
} from "@second-home/shared";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommunityPinsPanel } from "./CommunityPinsPanel";
import { GujaratOriginPicker } from "./GujaratOriginPicker";
import { HexClusterDetailCard } from "./HexClusterDetailCard";
import { MobileHandoffModal } from "./MobileHandoffModal";
import { NeighborhoodQuickJump } from "./NeighborhoodQuickJump";
import { SanAntonioHexMap, type MapFlyToTarget } from "./SanAntonioHexMap";

type WebPreviewExplorerProps = {
  initialCells: readonly AggregatedH3Cell[];
  initialSource: "live" | "preview";
  initialError?: string;
  initialCommunityPins?: readonly CommunityPin[];
  initialPinsSource?: "live" | "preview";
  initialPinsError?: string;
};

type ApiDensityPayload = {
  cells?: AggregatedH3Cell[];
  source?: "live" | "preview";
  message?: string;
};

type ApiCommunityPinsPayload = {
  pins?: CommunityPin[];
  source?: "live" | "preview";
  message?: string;
};

export function WebPreviewExplorer({
  initialCells,
  initialSource,
  initialError,
  initialCommunityPins = [],
  initialPinsSource = "preview",
  initialPinsError,
}: WebPreviewExplorerProps) {
  const searchParams = useSearchParams();
  const initialOrigin = useMemo(
    () => parseOriginDeepLinkParam(searchParams.get("origin_id")),
    [searchParams],
  );

  const [selectedOrigin, setSelectedOrigin] = useState<GujaratLocation | null>(initialOrigin);
  const [loadedOrigin, setLoadedOrigin] = useState<GujaratLocation | null>(null);
  const [cells, setCells] = useState<readonly AggregatedH3Cell[]>(initialCells);
  const [source, setSource] = useState<"live" | "preview">(initialSource);
  const [error, setError] = useState<string | undefined>(initialError);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedHexId, setSelectedHexId] = useState<string | null>(
    initialCells[0]?.h3Index ?? null,
  );
  const [showCommunityPins, setShowCommunityPins] = useState(true);
  const [activeSideTab, setActiveSideTab] = useState<"clusters" | "spots">("clusters");
  const [communityPins, setCommunityPins] = useState<readonly CommunityPin[]>(initialCommunityPins);
  const [pinsSource, setPinsSource] = useState<"live" | "preview">(initialPinsSource);
  const [pinsError, setPinsError] = useState<string | undefined>(initialPinsError);
  const [isLoadingPins, setIsLoadingPins] = useState(false);
  const [pinCategory, setPinCategory] = useState<CommunityPinCategory | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(
    initialCommunityPins[0]?.id ?? null,
  );
  const [activeNeighborhood, setActiveNeighborhood] = useState<string | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<MapFlyToTarget | null>(null);
  const [isHandoffOpen, setIsHandoffOpen] = useState(false);
  const flyNonceRef = useRef(0);
  const skipInitialAllFetchRef = useRef(initialOrigin === null && !initialError);
  const skipInitialPinsFetchRef = useRef(!initialPinsError);
  const selectedOriginRef = useRef(selectedOrigin);

  useEffect(() => {
    selectedOriginRef.current = selectedOrigin;
  }, [selectedOrigin]);

  const activeDistrict = selectedOrigin?.district ?? null;

  useEffect(() => {
    if (skipInitialAllFetchRef.current && activeDistrict === null) {
      skipInitialAllFetchRef.current = false;
      return;
    }
    skipInitialAllFetchRef.current = false;

    const controller = new AbortController();
    const url = activeDistrict
      ? `/api/h3-density?district=${encodeURIComponent(activeDistrict)}`
      : "/api/h3-density";

    setIsLoading(true);
    setError(undefined);

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json()) as ApiDensityPayload;
        if (!res.ok) {
          throw new Error(body.message ?? "Unable to load neighborhood clusters.");
        }
        const nextCells = Array.isArray(body.cells) ? body.cells : [];
        setCells(nextCells);
        setLoadedOrigin(selectedOriginRef.current);
        setSource(body.source === "live" ? "live" : "preview");
        setSelectedHexId((prev) =>
          prev && nextCells.some((cell) => cell.h3Index === prev)
            ? prev
            : (nextCells[0]?.h3Index ?? null),
        );
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(
          err instanceof Error ? err.message : "Unable to load neighborhood clusters right now.",
        );
        setCells([]);
        setLoadedOrigin(selectedOriginRef.current);
        setSelectedHexId(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeDistrict]);

  useEffect(() => {
    if (skipInitialPinsFetchRef.current && pinCategory === null) {
      skipInitialPinsFetchRef.current = false;
      return;
    }
    skipInitialPinsFetchRef.current = false;

    const controller = new AbortController();
    const url = pinCategory
      ? `/api/community-pins?category=${encodeURIComponent(pinCategory)}`
      : "/api/community-pins";

    setIsLoadingPins(true);
    setPinsError(undefined);

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json()) as ApiCommunityPinsPayload;
        if (!res.ok) {
          throw new Error(body.message ?? "Unable to load community spots.");
        }
        const nextPins = Array.isArray(body.pins) ? body.pins : [];
        setCommunityPins(nextPins);
        setPinsSource(body.source === "live" ? "live" : "preview");
        setSelectedPinId((prev) =>
          prev && nextPins.some((pin) => pin.id === prev) ? prev : (nextPins[0]?.id ?? null),
        );
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setPinsError(
          err instanceof Error ? err.message : "Unable to load community spots right now.",
        );
        setCommunityPins([]);
        setSelectedPinId(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingPins(false);
        }
      });

    return () => controller.abort();
  }, [pinCategory]);

  const handleSelectOrigin = useCallback((origin: GujaratLocation | null) => {
    setSelectedOrigin(origin);
    if (typeof window === "undefined") {
      return;
    }
    const nextUrl = new URL(window.location.href);
    if (origin) {
      nextUrl.searchParams.set("origin_id", origin.id);
    } else {
      nextUrl.searchParams.delete("origin_id");
    }
    window.history.replaceState(null, "", nextUrl.toString());
  }, []);

  const handleJumpNeighborhood = useCallback(
    (target: { name: string | null; lat: number; lng: number; zoom: number }) => {
      flyNonceRef.current += 1;
      setActiveNeighborhood(target.name);
      setFlyToTarget({
        lat: target.lat,
        lng: target.lng,
        zoom: target.zoom,
        nonce: flyNonceRef.current,
      });
    },
    [],
  );

  const selectedCell = useMemo(
    () => cells.find((cell) => cell.h3Index === selectedHexId) ?? null,
    [cells, selectedHexId],
  );

  const selectedPin = useMemo(
    () => communityPins.find((pin) => pin.id === selectedPinId) ?? null,
    [communityPins, selectedPinId],
  );

  const visibleCommunityPins = useMemo(
    () => (showCommunityPins ? communityPins : []),
    [communityPins, showCommunityPins],
  );

  const displayOrigin = useMemo(() => {
    const loadedDistrict = loadedOrigin?.district ?? null;
    if (loadedDistrict === activeDistrict) {
      return selectedOrigin;
    }
    return loadedOrigin;
  }, [activeDistrict, loadedOrigin, selectedOrigin]);

  return (
    <section className="flex flex-1 flex-col gap-4">
      <GujaratOriginPicker selectedOrigin={selectedOrigin} onSelectOrigin={handleSelectOrigin} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <NeighborhoodQuickJump
          activeNeighborhood={activeNeighborhood}
          onJump={handleJumpNeighborhood}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !showCommunityPins;
              setShowCommunityPins(next);
              if (next) {
                setActiveSideTab("spots");
              } else if (activeSideTab === "spots") {
                setActiveSideTab("clusters");
              }
            }}
            className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              showCommunityPins
                ? "border-teal-600 bg-teal-50 text-teal-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {showCommunityPins ? "Hide Taste of Home Spots" : "Show Taste of Home Spots"}
          </button>
          <button
            type="button"
            onClick={() => setIsHandoffOpen(true)}
            className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
          >
            Add My Pin
          </button>
        </div>
      </div>

      <div className="grid flex-1 gap-4 lg:grid-cols-[1fr_360px]">
        <div className="min-h-[440px] lg:min-h-[560px]">
          <SanAntonioHexMap
            cells={cells}
            selectedHexId={selectedHexId}
            onSelectHex={(cell) => {
              setSelectedHexId(cell.h3Index);
              setActiveNeighborhood(cell.neighborhoodName);
              setActiveSideTab("clusters");
            }}
            flyToTarget={flyToTarget}
            communityPins={visibleCommunityPins}
            selectedPinId={selectedPinId}
            onSelectCommunityPin={(pin) => {
              setSelectedPinId(pin.id);
              setActiveSideTab("spots");
            }}
          />
        </div>

        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              aria-pressed={activeSideTab === "clusters"}
              onClick={() => setActiveSideTab("clusters")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeSideTab === "clusters"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Neighbors ({cells.length})
            </button>
            <button
              type="button"
              aria-pressed={activeSideTab === "spots"}
              onClick={() => {
                setShowCommunityPins(true);
                setActiveSideTab("spots");
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeSideTab === "spots"
                  ? "bg-white text-teal-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Taste of Home ({communityPins.length})
            </button>
          </div>

          {activeSideTab === "clusters" ? (
            <HexClusterDetailCard
              cells={cells}
              selectedCell={selectedCell}
              selectedOrigin={displayOrigin}
              source={source}
              isLoading={isLoading}
              error={error}
              onResetToAllGujarat={() => handleSelectOrigin(null)}
              onOpenHandoff={() => setIsHandoffOpen(true)}
            />
          ) : (
            <CommunityPinsPanel
              pins={communityPins}
              selectedPin={selectedPin}
              activeCategory={pinCategory}
              source={pinsSource}
              isLoading={isLoadingPins}
              error={pinsError}
              onSelectCategory={setPinCategory}
              onSelectPin={(pin) => {
                setSelectedPinId(pin.id);
                flyNonceRef.current += 1;
                setFlyToTarget({
                  lat: pin.lat,
                  lng: pin.lng,
                  zoom: 12.6,
                  nonce: flyNonceRef.current,
                });
              }}
              onOpenHandoff={() => setIsHandoffOpen(true)}
            />
          )}
        </div>
      </div>

      <MobileHandoffModal
        isOpen={isHandoffOpen}
        onClose={() => setIsHandoffOpen(false)}
        selectedOrigin={selectedOrigin}
      />
    </section>
  );
}
