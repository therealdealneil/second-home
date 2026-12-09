"use client";

import {
  parseOriginDeepLinkParam,
  type AggregatedH3Cell,
  type GujaratLocation,
} from "@second-home/shared";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GujaratOriginPicker } from "./GujaratOriginPicker";
import { HexClusterDetailCard } from "./HexClusterDetailCard";
import { MobileHandoffModal } from "./MobileHandoffModal";
import { NeighborhoodQuickJump } from "./NeighborhoodQuickJump";
import { SanAntonioHexMap, type MapFlyToTarget } from "./SanAntonioHexMap";

type WebPreviewExplorerProps = {
  initialCells: readonly AggregatedH3Cell[];
  initialSource: "live" | "preview";
  initialError?: string;
};

type ApiDensityPayload = {
  cells?: AggregatedH3Cell[];
  source?: "live" | "preview";
  message?: string;
};

export function WebPreviewExplorer({
  initialCells,
  initialSource,
  initialError,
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
  const [activeNeighborhood, setActiveNeighborhood] = useState<string | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<MapFlyToTarget | null>(null);
  const [isHandoffOpen, setIsHandoffOpen] = useState(false);
  const flyNonceRef = useRef(0);
  const skipInitialAllFetchRef = useRef(initialOrigin === null && !initialError);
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
        <button
          type="button"
          onClick={() => setIsHandoffOpen(true)}
          className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
        >
          Add My Pin
        </button>
      </div>

      <div className="grid flex-1 gap-4 lg:grid-cols-[1fr_360px]">
        <div className="min-h-[440px] lg:min-h-[560px]">
          <SanAntonioHexMap
            cells={cells}
            selectedHexId={selectedHexId}
            onSelectHex={(cell) => {
              setSelectedHexId(cell.h3Index);
              setActiveNeighborhood(cell.neighborhoodName);
            }}
            flyToTarget={flyToTarget}
          />
        </div>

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
      </div>

      <MobileHandoffModal
        isOpen={isHandoffOpen}
        onClose={() => setIsHandoffOpen(false)}
        selectedOrigin={selectedOrigin}
      />
    </section>
  );
}
