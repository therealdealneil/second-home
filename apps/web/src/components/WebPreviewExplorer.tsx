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
import {
  aggregateNeighborhoodSummaries,
  summarizeVisibleClusters,
  type NeighborhoodSummary,
} from "@/lib/explorerHelpers";
import { CommunityPinsPanel } from "./CommunityPinsPanel";
import { GujaratOriginPicker } from "./GujaratOriginPicker";
import { HexClusterDetailCard } from "./HexClusterDetailCard";
import { MobileHandoffModal } from "./MobileHandoffModal";
import { NeighborhoodQuickJump } from "./NeighborhoodQuickJump";
import { SanAntonioHexMap, type MapFlyToTarget } from "./SanAntonioHexMap";
import { SiteHeader } from "./SiteHeader";
import { WaitlistModal } from "./WaitlistModal";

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
  const [selectedNeighborhoodName, setSelectedNeighborhoodName] = useState<string | null>(
    () => aggregateNeighborhoodSummaries(initialCells)[0]?.name ?? null,
  );
  const [showCommunityPins, setShowCommunityPins] = useState(false);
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
  const [fitBoundsNonce, setFitBoundsNonce] = useState(0);
  const [isHandoffOpen, setIsHandoffOpen] = useState(false);
  const [isWaitlistOpen, setIsWaitlistOpen] = useState(false);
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
        const nextNeighborhoods = aggregateNeighborhoodSummaries(nextCells);
        setCells(nextCells);
        setLoadedOrigin(selectedOriginRef.current);
        setSource(body.source === "live" ? "live" : "preview");
        setSelectedNeighborhoodName((prev) =>
          prev && nextNeighborhoods.some((n) => n.name === prev)
            ? prev
            : (nextNeighborhoods[0]?.name ?? null),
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
        setSelectedNeighborhoodName(null);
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

  const neighborhoods = useMemo(() => aggregateNeighborhoodSummaries(cells), [cells]);

  const handleJumpNeighborhood = useCallback(
    (target: { name: string | null; lat: number; lng: number; zoom: number }) => {
      setActiveNeighborhood(target.name);
      if (target.name === null) {
        setFlyToTarget(null);
        setFitBoundsNonce((prev) => prev + 1);
        return;
      }

      const match = neighborhoods.find((n) => n.name === target.name);
      if (match) {
        setSelectedNeighborhoodName(match.name);
        setActiveSideTab("clusters");
      }

      flyNonceRef.current += 1;
      setFlyToTarget({
        lat: match ? match.center.lat : target.lat,
        lng: match ? match.center.lng : target.lng,
        zoom: target.zoom,
        nonce: flyNonceRef.current,
      });
    },
    [neighborhoods],
  );

  const openAppModal = useCallback(() => {
    setIsWaitlistOpen(false);
    setIsHandoffOpen(true);
  }, []);

  const openWaitlistModal = useCallback(() => {
    setIsHandoffOpen(false);
    setIsWaitlistOpen(true);
  }, []);

  const handleSelectNeighborhood = useCallback((neighborhood: NeighborhoodSummary) => {
    setSelectedNeighborhoodName(neighborhood.name);
    setActiveNeighborhood(neighborhood.name);
    setActiveSideTab("clusters");
    flyNonceRef.current += 1;
    setFlyToTarget({
      lat: neighborhood.center.lat,
      lng: neighborhood.center.lng,
      zoom: 11.8,
      nonce: flyNonceRef.current,
    });
  }, []);

  const handleSelectNeighborhoodByName = useCallback(
    (name: string) => {
      const match = neighborhoods.find((n) => n.name === name);
      if (match) {
        handleSelectNeighborhood(match);
      }
    },
    [handleSelectNeighborhood, neighborhoods],
  );

  const selectedNeighborhood = useMemo(
    () => neighborhoods.find((n) => n.name === selectedNeighborhoodName) ?? null,
    [neighborhoods, selectedNeighborhoodName],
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

  const initialSummary = useMemo(() => summarizeVisibleClusters(initialCells), [initialCells]);
  const handleToggleCommunityPins = useCallback(() => {
    setShowCommunityPins((prev) => !prev);
  }, []);

  const handleSelectSideTab = useCallback(
    (nextTab: "clusters" | "spots") => {
      setActiveSideTab(nextTab);
      if (nextTab === "clusters" && activeSideTab === "spots") {
        setFlyToTarget(null);
        setFitBoundsNonce((prev) => prev + 1);
      }
    },
    [activeSideTab],
  );

  const topNeighborhoodLabel = initialSummary.topNeighborhoods[0]?.name ?? "Greater San Antonio";
  const topNeighborhoodCount = initialSummary.topNeighborhoods[0]?.count ?? 0;
  const heroDistrictLabel = useMemo(() => {
    const uniqueDistricts = Array.from(
      new Set(initialCells.flatMap((cell) => cell.districts)),
    ).slice(0, 3);
    if (uniqueDistricts.length === 0) {
      return "Verified Gujarat diaspora families";
    }
    if (uniqueDistricts.length === 1) {
      return `${uniqueDistricts[0]} families`;
    }
    const last = uniqueDistricts[uniqueDistricts.length - 1];
    return `${uniqueDistricts.slice(0, -1).join(", ")} & ${last} families`;
  }, [initialCells]);

  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader onOpenAppModal={openAppModal} onOpenWaitlistModal={openWaitlistModal} />

      <main id="top" className="flex-1">
        {/* Compact Editorial Split Hero */}
        <section className="border-b border-light-outline-variant bg-light-surface-container-low">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-6 px-4 py-5 md:grid-cols-12 md:gap-8 md:px-8 lg:py-8">
            {/* Hero Copy */}
            <div className="flex flex-col gap-4 md:col-span-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 self-start rounded-full border border-light-outline-variant bg-light-surface-container px-3 py-1">
                <span
                  className="material-symbols-outlined text-[16px] text-light-primary"
                  aria-hidden="true"
                >
                  diversity_3
                </span>
                <span className="font-label text-label-sm text-light-on-surface">
                  Gujarat Diaspora · Greater San Antonio
                </span>
              </div>

              <h1 className="font-headline text-headline-lg-mobile text-balance text-light-on-surface md:text-headline-lg lg:text-[2.5rem] lg:leading-[2.9rem]">
                Find your people. Feel at home in San Antonio.
              </h1>

              <p className="max-w-prose font-body text-body-md text-pretty text-light-on-surface-variant lg:text-body-lg">
                Discover Gujarat families living in your neighborhood, connect over shared hometown
                roots, and explore trusted local grocers, temples, and gathering spots.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={openAppModal}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary px-5 py-2.5 font-label text-label-lg text-light-on-primary transition-colors duration-120 ease-out hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    smartphone
                  </span>
                  <span>Join on the Mobile App</span>
                </button>

                <a
                  href="#map-explorer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-5 py-2.5 font-label text-label-lg text-light-on-surface transition-colors duration-120 ease-out hover:bg-light-surface-container"
                >
                  <span
                    className="material-symbols-outlined text-[18px] text-light-primary"
                    aria-hidden="true"
                  >
                    map
                  </span>
                  <span>Explore Neighborhoods</span>
                </a>
              </div>

              {/* Community Summary Strip */}
              <div className="grid max-w-md grid-cols-3 gap-4 border-t border-light-outline-variant pt-3">
                <div className="flex flex-col gap-0.5">
                  <span className="font-headline text-title-lg tabular-nums text-light-primary lg:text-headline-md">
                    {initialSummary.totalHouseholds}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Verified homes
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="font-headline text-title-lg tabular-nums text-light-secondary lg:text-headline-md">
                    {initialSummary.clusterCount}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Active neighborhoods
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="font-headline text-title-lg tabular-nums text-light-tertiary lg:text-headline-md">
                    {initialCommunityPins.length}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Taste of Home spots
                  </span>
                </div>
              </div>
            </div>

            {/* Hero Editorial Photo Card (hidden on narrow mobile to reach map faster) */}
            <div className="hidden flex-col items-center justify-center md:col-span-6 md:flex lg:col-span-5">
              <div className="w-full max-w-lg overflow-hidden rounded-xl border border-light-outline-variant bg-light-surface-container-lowest p-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/hero_diaspora_gathering.jpg"
                  alt="Gujarati-American neighbors sharing chai and sweets on a sunlit San Antonio patio"
                  className="aspect-[4/3] w-full rounded-lg object-cover object-center"
                />
                <div className="flex items-center justify-between gap-3 px-2 pb-1 pt-3">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="material-symbols-outlined shrink-0 text-[18px] text-light-secondary"
                      aria-hidden="true"
                    >
                      location_on
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-label text-label-md text-light-on-surface">
                        {topNeighborhoodLabel}
                      </span>
                      <span className="truncate font-body text-body-sm text-light-on-surface-variant">
                        {heroDistrictLabel}
                      </span>
                    </div>
                  </div>
                  {topNeighborhoodCount > 0 ? (
                    <span className="shrink-0 rounded-full bg-light-secondary-container px-3 py-0.5 font-mono text-mono-md tabular-nums text-light-on-secondary-container">
                      {topNeighborhoodCount} homes
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Neighborhood Map Explorer */}
        <section
          id="map-explorer"
          className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-6 md:px-8"
        >
          {/* Section Header + Search & Quick Jump */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-headline-lg-mobile text-light-on-surface md:text-headline-lg">
                Greater San Antonio Neighborhood Map
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Filter by your Gujarat hometown or jump to a San Antonio area to explore nearby
                families and Taste of Home spots.
              </p>
            </div>

            {/* Searchable Gujarat Hometown Picker */}
            <GujaratOriginPicker
              selectedOrigin={selectedOrigin}
              onSelectOrigin={handleSelectOrigin}
            />

            {/* Jump To Neighborhood Filter Bar */}
            <NeighborhoodQuickJump
              activeNeighborhood={activeNeighborhood}
              onJump={handleJumpNeighborhood}
            />
          </div>

          {/* 2-Column Map + Detail Sidebar */}
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            {/* Left: Interactive San Antonio Map (8 cols) */}
            <div className="min-h-[380px] min-w-0 lg:col-span-8 lg:min-h-[520px]">
              <SanAntonioHexMap
                cells={cells}
                neighborhoods={neighborhoods}
                selectedNeighborhoodName={selectedNeighborhoodName}
                onSelectNeighborhood={handleSelectNeighborhood}
                flyToTarget={flyToTarget}
                fitBoundsNonce={fitBoundsNonce}
                communityPins={visibleCommunityPins}
                communityPinsCount={communityPins.length}
                showCommunityPins={showCommunityPins}
                onToggleCommunityPins={handleToggleCommunityPins}
                selectedPinId={selectedPinId}
                onSelectCommunityPin={(pin) => {
                  setSelectedPinId(pin.id);
                  setActiveSideTab("spots");
                }}
              />
            </div>

            {/* Right: Sidebar Explorer (4 cols) */}
            <aside className="flex min-w-0 flex-col gap-4 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-5 lg:col-span-4 lg:p-6">
              <div
                role="tablist"
                aria-label="Explorer views"
                className="grid grid-cols-2 rounded-full border border-light-outline-variant bg-light-surface-container p-1"
              >
                <button
                  id="tab-neighbors"
                  role="tab"
                  type="button"
                  aria-selected={activeSideTab === "clusters"}
                  aria-controls="panel-neighbors"
                  tabIndex={activeSideTab === "clusters" ? 0 : -1}
                  onClick={() => handleSelectSideTab("clusters")}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                      event.preventDefault();
                      handleSelectSideTab("spots");
                      document.getElementById("tab-spots")?.focus();
                    }
                  }}
                  className={`rounded-full px-3 py-2 font-label text-label-md transition-colors duration-120 ${
                    activeSideTab === "clusters"
                      ? "bg-light-surface-container-lowest text-light-on-surface"
                      : "text-light-on-surface-variant hover:text-light-on-surface"
                  }`}
                >
                  Neighbors ({neighborhoods.length})
                </button>
                <button
                  id="tab-spots"
                  role="tab"
                  type="button"
                  aria-selected={activeSideTab === "spots"}
                  aria-controls="panel-spots"
                  tabIndex={activeSideTab === "spots" ? 0 : -1}
                  onClick={() => handleSelectSideTab("spots")}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                      event.preventDefault();
                      handleSelectSideTab("clusters");
                      document.getElementById("tab-neighbors")?.focus();
                    }
                  }}
                  className={`rounded-full px-3 py-2 font-label text-label-md transition-colors duration-120 ${
                    activeSideTab === "spots"
                      ? "bg-light-surface-container-lowest text-light-secondary"
                      : "text-light-on-surface-variant hover:text-light-on-surface"
                  }`}
                >
                  Taste of Home ({communityPins.length})
                </button>
              </div>

              {activeSideTab === "clusters" ? (
                <div
                  id="panel-neighbors"
                  role="tabpanel"
                  aria-labelledby="tab-neighbors"
                  tabIndex={0}
                  className="flex flex-1 flex-col"
                >
                  <HexClusterDetailCard
                    cells={cells}
                    neighborhoods={neighborhoods}
                    selectedNeighborhood={selectedNeighborhood}
                    selectedOrigin={displayOrigin}
                    source={source}
                    isLoading={isLoading}
                    error={error}
                    onResetToAllGujarat={() => handleSelectOrigin(null)}
                    onSelectNeighborhood={handleSelectNeighborhoodByName}
                    onOpenHandoff={openAppModal}
                    onOpenWaitlist={openWaitlistModal}
                  />
                </div>
              ) : (
                <div
                  id="panel-spots"
                  role="tabpanel"
                  aria-labelledby="tab-spots"
                  tabIndex={0}
                  className="flex flex-1 flex-col"
                >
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
                      setShowCommunityPins(true);
                      flyNonceRef.current += 1;
                      setFlyToTarget({
                        lat: pin.lat,
                        lng: pin.lng,
                        zoom: 12.6,
                        nonce: flyNonceRef.current,
                      });
                    }}
                    onOpenHandoff={openAppModal}
                  />
                </div>
              )}
            </aside>
          </div>
        </section>
      </main>

      <MobileHandoffModal
        isOpen={isHandoffOpen}
        onClose={() => setIsHandoffOpen(false)}
        selectedOrigin={selectedOrigin}
      />

      <WaitlistModal isOpen={isWaitlistOpen} onClose={() => setIsWaitlistOpen(false)} />
    </div>
  );
}
