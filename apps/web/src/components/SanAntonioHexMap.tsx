"use client";

import {
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_CATEGORY_META,
  communityPinsToGeoJson,
  h3CellsToGeoJson,
  h3CellsToLabelPointsGeoJson,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  SAN_ANTONIO_NEIGHBORHOODS,
  type AggregatedH3Cell,
  type CommunityPin,
  type LatLng,
} from "@second-home/shared";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";

export type MapFlyToTarget = LatLng & {
  zoom?: number;
  nonce?: number;
};

export type SanAntonioHexMapProps = {
  cells: readonly AggregatedH3Cell[];
  selectedHexId: string | null;
  onSelectHex: (cell: AggregatedH3Cell) => void;
  flyToTarget?: MapFlyToTarget | null;
  fitBoundsNonce?: number;
  communityPins?: readonly CommunityPin[];
  communityPinsCount?: number;
  showCommunityPins?: boolean;
  onToggleCommunityPins?: () => void;
  selectedPinId?: string | null;
  onSelectCommunityPin?: (pin: CommunityPin) => void;
};

const HEX_SOURCE_ID = "h3-density-polygons";
const LABEL_SOURCE_ID = "h3-density-labels";
const FILL_LAYER_ID = "h3-density-fill";
const SELECTED_FILL_LAYER_ID = "h3-density-selected-fill";
const OUTLINE_LAYER_ID = "h3-density-outline";
const HOVER_OUTLINE_LAYER_ID = "h3-density-hover-outline";
const SELECTED_HALO_LAYER_ID = "h3-density-selected-halo";
const SELECTED_OUTLINE_LAYER_ID = "h3-density-selected-outline";
const LABEL_BADGE_LAYER_ID = "h3-density-count-badges";
const SELECTED_LABEL_BADGE_LAYER_ID = "h3-density-selected-count-badges";
const LABEL_LAYER_ID = "h3-density-count-labels";
const SELECTED_LABEL_LAYER_ID = "h3-density-selected-count-labels";
const PINS_SOURCE_ID = "community-pins-source";
const PINS_CIRCLE_LAYER_ID = "community-pins-circles";
const PINS_SELECTED_LAYER_ID = "community-pins-selected";

const SVG_BOUNDS = {
  minLng: -98.88,
  maxLng: -98.02,
  minLat: 29.18,
  maxLat: 29.86,
  width: 860,
  height: 580,
} as const;

function projectToSvg(lat: number, lng: number): { x: number; y: number } {
  const xRatio = (lng - SVG_BOUNDS.minLng) / (SVG_BOUNDS.maxLng - SVG_BOUNDS.minLng);
  const yRatio = (SVG_BOUNDS.maxLat - lat) / (SVG_BOUNDS.maxLat - SVG_BOUNDS.minLat);
  return {
    x: xRatio * SVG_BOUNDS.width,
    y: yRatio * SVG_BOUNDS.height,
  };
}

function fillColorForCount(count: number): string {
  if (count >= 15) return "#973311";
  if (count >= 8) return "#B84A27";
  if (count >= 4) return "#D9822B";
  return "#E5A567";
}

function computeCellsBounds(cells: readonly AggregatedH3Cell[]): mapboxgl.LngLatBounds | null {
  if (cells.length === 0) {
    return null;
  }
  const bounds = new mapboxgl.LngLatBounds();
  let hasPoint = false;

  for (const cell of cells) {
    if (cell.boundary.length > 0) {
      for (const [lng, lat] of cell.boundary) {
        bounds.extend([lng, lat]);
        hasPoint = true;
      }
    } else {
      bounds.extend([cell.center.lng, cell.center.lat]);
      hasPoint = true;
    }
  }

  return hasPoint ? bounds : null;
}

function FloatingMapOverlays({
  showCommunityPins,
  onToggleCommunityPins,
  communityPinsCount,
  showLegend,
}: {
  showCommunityPins: boolean;
  onToggleCommunityPins?: () => void;
  communityPinsCount?: number;
  showLegend: boolean;
}) {
  return (
    <>
      {onToggleCommunityPins ? (
        <div className="pointer-events-none absolute left-3 top-3 z-10">
          <button
            type="button"
            aria-pressed={showCommunityPins}
            onClick={onToggleCommunityPins}
            className={`pointer-events-auto inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3.5 py-1.5 font-label text-label-sm shadow-xs backdrop-blur-xs transition-colors duration-120 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
              showCommunityPins
                ? "border-light-secondary bg-light-secondary text-light-on-secondary"
                : "border-light-outline-variant bg-light-surface-container-lowest/95 text-light-on-surface hover:bg-light-surface-container"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              restaurant
            </span>
            <span>
              Taste of Home Spots
              {typeof communityPinsCount === "number" ? ` (${communityPinsCount})` : ""}
            </span>
          </button>
        </div>
      ) : null}

      {showLegend ? (
        <div
          aria-label="Community spot categories"
          className="pointer-events-none absolute bottom-3 left-3 z-10 hidden max-w-[calc(100%-13rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest/95 px-3 py-1.5 shadow-xs backdrop-blur-xs sm:flex"
        >
          {COMMUNITY_PIN_CATEGORIES.map((category) => {
            const meta = COMMUNITY_PIN_CATEGORY_META[category];
            return (
              <span
                key={category}
                className="inline-flex items-center gap-1.5 font-label text-[11px] text-light-on-surface-variant"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: meta.color }}
                  aria-hidden="true"
                />
                <span>{meta.shortLabel}</span>
              </span>
            );
          })}
        </div>
      ) : null}

      <div
        aria-label="Household density scale"
        className="pointer-events-none absolute bottom-8 right-3 z-10 hidden items-center gap-2 whitespace-nowrap rounded-full border border-light-outline-variant bg-light-surface-container-lowest/95 px-3 py-1.5 shadow-xs backdrop-blur-xs sm:flex"
      >
        <span className="font-mono text-[11px] tabular-nums text-light-on-surface-variant">2</span>
        <span
          className="h-2 w-16 rounded-full"
          style={{
            background:
              "linear-gradient(90deg, #E5A567 0%, #D9822B 35%, #B84A27 70%, #973311 100%)",
          }}
          aria-hidden="true"
        />
        <span className="font-mono text-[11px] tabular-nums text-light-on-surface-variant">
          18+ homes
        </span>
      </div>
    </>
  );
}

function SvgFallbackHexMap({
  cells,
  selectedHexId,
  onSelectHex,
  flyToTarget,
  communityPins = [],
  communityPinsCount,
  showCommunityPins = false,
  onToggleCommunityPins,
  selectedPinId = null,
  onSelectCommunityPin,
}: SanAntonioHexMapProps) {
  const activeCenter = flyToTarget ?? SAN_ANTONIO_DEFAULT_CENTER;
  const isZoomedIn = Boolean(flyToTarget?.zoom && flyToTarget.zoom >= 11.5);

  const viewBox = useMemo(() => {
    if (!isZoomedIn) {
      return `0 0 ${SVG_BOUNDS.width} ${SVG_BOUNDS.height}`;
    }
    const centerPt = projectToSvg(activeCenter.lat, activeCenter.lng);
    const w = SVG_BOUNDS.width * 0.52;
    const h = SVG_BOUNDS.height * 0.52;
    const x = Math.max(0, Math.min(SVG_BOUNDS.width - w, centerPt.x - w / 2));
    const y = Math.max(0, Math.min(SVG_BOUNDS.height - h, centerPt.y - h / 2));
    return `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
  }, [activeCenter.lat, activeCenter.lng, isZoomedIn]);

  return (
    <div className="flex h-full w-full flex-col justify-between overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface-container-low">
      <div className="relative flex-1">
        <svg
          viewBox={viewBox}
          className="h-full w-full select-none transition-all duration-500"
          role="img"
          aria-label="Greater San Antonio H3 neighborhood density map"
        >
          {/* Warm sandstone cartographic ground */}
          <rect width={SVG_BOUNDS.width} height={SVG_BOUNDS.height} fill="#FAF1EA" />

          {/* Subtle arterial grid */}
          <g stroke="#EBD5D0" strokeWidth="1.2" fill="none">
            {[140, 280, 420, 560, 700].map((x) => (
              <line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={SVG_BOUNDS.height} />
            ))}
            {[120, 240, 360, 480].map((y) => (
              <line key={`hy-${y}`} x1={0} y1={y} x2={SVG_BOUNDS.width} y2={y} />
            ))}
          </g>

          {/* Stylized Loop 1604 / 410 highways */}
          <g stroke="#DEC0B8" strokeWidth="2.2" fill="none">
            <ellipse cx="430" cy="290" rx="285" ry="205" />
            <ellipse cx="440" cy="315" rx="165" ry="120" />
            <path d="M120 40 L 450 325 L 750 510" />
            <path d="M770 80 L 450 325 L 170 540" />
          </g>

          {/* San Antonio River ribbon */}
          <path
            d="M420 130 Q 440 250 455 325 T 500 540"
            stroke="#B5EEDD"
            strokeWidth="4"
            fill="none"
            strokeLinecap="round"
          />

          {/* San Antonio neighborhood reference labels */}
          {SAN_ANTONIO_NEIGHBORHOODS.map((area) => {
            const pt = projectToSvg(area.lat, area.lng);
            return (
              <g key={area.name} transform={`translate(${pt.x}, ${pt.y})`}>
                <circle r="3" fill="#8B716A" opacity="0.6" />
                <text
                  y="-9"
                  textAnchor="middle"
                  fill="#715952"
                  fontSize="11.5"
                  fontWeight="600"
                  className="pointer-events-none"
                >
                  {area.name}
                </text>
              </g>
            );
          })}

          {/* K-anonymous H3 Res-7 Hexagons */}
          {cells.map((cell) => {
            const points = cell.boundary
              .map(([lng, lat]) => {
                const pt = projectToSvg(lat, lng);
                return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
              })
              .join(" ");
            const centerPt = projectToSvg(cell.center.lat, cell.center.lng);
            const isSelected = cell.h3Index === selectedHexId;

            return (
              <g
                key={cell.h3Index}
                onClick={() => onSelectHex(cell)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectHex(cell);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`${cell.householdCount} households near ${cell.neighborhoodName}`}
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
              >
                <polygon
                  points={points}
                  fill={fillColorForCount(cell.householdCount)}
                  fillOpacity={isSelected ? 0.58 : 0.4}
                  stroke={isSelected ? "#973311" : "#B84A27"}
                  strokeWidth={isSelected ? 3.2 : 1.8}
                />
                <circle
                  cx={centerPt.x}
                  cy={centerPt.y}
                  r={isSelected ? 15 : 13.5}
                  fill={isSelected ? "#973311" : "#FFFFFF"}
                  stroke={isSelected ? "#FFF8F6" : "#973311"}
                  strokeWidth={2.2}
                />
                <text
                  x={centerPt.x}
                  y={centerPt.y + 4.5}
                  textAnchor="middle"
                  fill={isSelected ? "#FFFFFF" : "#973311"}
                  fontSize="13"
                  fontWeight="700"
                  fontFamily="var(--font-jetbrains-mono), monospace"
                  className="pointer-events-none"
                >
                  {cell.householdCount}
                </text>
              </g>
            );
          })}

          {/* Community Spots ("Taste of Home") */}
          {communityPins.map((pin) => {
            const pt = projectToSvg(pin.lat, pin.lng);
            const isSelected = pin.id === selectedPinId;
            const color = COMMUNITY_PIN_CATEGORY_META[pin.category].color;
            return (
              <g
                key={pin.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                onClick={() => onSelectCommunityPin?.(pin)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectCommunityPin?.(pin);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`${pin.name} (${COMMUNITY_PIN_CATEGORY_META[pin.category].label})`}
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                {isSelected ? (
                  <circle r="11" fill="none" stroke="#241916" strokeWidth="2.2" />
                ) : null}
                <circle r="7" fill={color} stroke="#FFFFFF" strokeWidth="2" />
              </g>
            );
          })}
        </svg>

        <FloatingMapOverlays
          showCommunityPins={showCommunityPins}
          onToggleCommunityPins={onToggleCommunityPins}
          communityPinsCount={communityPinsCount}
          showLegend={showCommunityPins && communityPins.length > 0}
        />

        <div className="pointer-events-none absolute right-3 top-3 rounded-full border border-light-outline-variant bg-light-surface-container-lowest/90 px-3 py-1 font-label text-label-sm text-light-on-surface-variant backdrop-blur-xs">
          San Antonio Neighborhood Map
        </div>
      </div>
    </div>
  );
}

export function SanAntonioHexMap({
  cells,
  selectedHexId,
  onSelectHex,
  flyToTarget,
  fitBoundsNonce = 0,
  communityPins = [],
  communityPinsCount,
  showCommunityPins = false,
  onToggleCommunityPins,
  selectedPinId = null,
  onSelectCommunityPin,
}: SanAntonioHexMapProps) {
  const mapboxToken = (process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "").trim();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const hasFittedInitiallyRef = useRef(false);
  const lastFlyNonceRef = useRef<number | undefined>(flyToTarget?.nonce);
  const lastCellsKeyRef = useRef<string>("");
  const lastFitBoundsNonceRef = useRef<number>(fitBoundsNonce);

  const cellsRef = useRef(cells);
  const onSelectRef = useRef(onSelectHex);
  const pinsRef = useRef(communityPins);
  const onSelectPinRef = useRef(onSelectCommunityPin);

  useEffect(() => {
    cellsRef.current = cells;
    onSelectRef.current = onSelectHex;
    pinsRef.current = communityPins;
    onSelectPinRef.current = onSelectCommunityPin;
  }, [cells, communityPins, onSelectCommunityPin, onSelectHex]);

  const polygonGeoJson = useMemo(() => h3CellsToGeoJson(cells), [cells]);
  const labelGeoJson = useMemo(() => h3CellsToLabelPointsGeoJson(cells), [cells]);
  const pinsGeoJson = useMemo(() => communityPinsToGeoJson(communityPins), [communityPins]);

  useEffect(() => {
    if (!mapboxToken || !containerRef.current || mapRef.current) {
      return;
    }

    let map: mapboxgl.Map;
    let loaded = false;
    try {
      mapboxgl.accessToken = mapboxToken;
      map = new mapboxgl.Map({
        container: containerRef.current,
        style: "mapbox://styles/mapbox/streets-v12",
        center: [SAN_ANTONIO_DEFAULT_CENTER.lng, SAN_ANTONIO_DEFAULT_CENTER.lat],
        zoom: SAN_ANTONIO_DEFAULT_ZOOM,
        attributionControl: true,
      });
    } catch {
      queueMicrotask(() => setWebglUnavailable(true));
      return;
    }

    mapRef.current = map;
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");

    map.on("error", () => {
      if (loaded) {
        return;
      }
      map.remove();
      mapRef.current = null;
      queueMicrotask(() => setWebglUnavailable(true));
    });

    map.on("load", () => {
      loaded = true;
      map.addSource(HEX_SOURCE_ID, {
        type: "geojson",
        data: h3CellsToGeoJson(cellsRef.current),
      });

      map.addSource(LABEL_SOURCE_ID, {
        type: "geojson",
        data: h3CellsToLabelPointsGeoJson(cellsRef.current),
      });

      map.addLayer({
        id: FILL_LAYER_ID,
        type: "fill",
        source: HEX_SOURCE_ID,
        paint: {
          "fill-color": [
            "interpolate",
            ["linear"],
            ["get", "householdCount"],
            2,
            "#E5A567",
            5,
            "#D9822B",
            10,
            "#B84A27",
            18,
            "#973311",
          ],
          "fill-opacity": 0.52,
        },
      });

      map.addLayer({
        id: SELECTED_FILL_LAYER_ID,
        type: "fill",
        source: HEX_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        paint: {
          "fill-color": [
            "interpolate",
            ["linear"],
            ["get", "householdCount"],
            2,
            "#D9822B",
            8,
            "#B84A27",
            16,
            "#973311",
          ],
          "fill-opacity": 0.68,
        },
      });

      map.addLayer({
        id: OUTLINE_LAYER_ID,
        type: "line",
        source: HEX_SOURCE_ID,
        paint: {
          "line-color": "#973311",
          "line-width": 1.6,
          "line-opacity": 0.78,
        },
      });

      map.addLayer({
        id: HOVER_OUTLINE_LAYER_ID,
        type: "line",
        source: HEX_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        paint: {
          "line-color": "#FFF8F6",
          "line-width": 3.5,
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: SELECTED_HALO_LAYER_ID,
        type: "line",
        source: HEX_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        paint: {
          "line-color": "#FFF8F6",
          "line-width": 6.5,
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: SELECTED_OUTLINE_LAYER_ID,
        type: "line",
        source: HEX_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        paint: {
          "line-color": "#973311",
          "line-width": 3.2,
        },
      });

      map.addLayer({
        id: LABEL_BADGE_LAYER_ID,
        type: "circle",
        source: LABEL_SOURCE_ID,
        paint: {
          "circle-radius": 13.5,
          "circle-color": "#FFFFFF",
          "circle-stroke-color": "#973311",
          "circle-stroke-width": 2.2,
        },
      });

      map.addLayer({
        id: SELECTED_LABEL_BADGE_LAYER_ID,
        type: "circle",
        source: LABEL_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        paint: {
          "circle-radius": 15,
          "circle-color": "#973311",
          "circle-stroke-color": "#FFF8F6",
          "circle-stroke-width": 2.5,
        },
      });

      map.addLayer({
        id: LABEL_LAYER_ID,
        type: "symbol",
        source: LABEL_SOURCE_ID,
        layout: {
          "text-field": ["to-string", ["get", "householdCount"]],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 13,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#973311",
        },
      });

      map.addLayer({
        id: SELECTED_LABEL_LAYER_ID,
        type: "symbol",
        source: LABEL_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        layout: {
          "text-field": ["to-string", ["get", "householdCount"]],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 13.5,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#FFFFFF",
        },
      });

      map.on("click", FILL_LAYER_ID, (event) => {
        const overlappingPins = map.queryRenderedFeatures(event.point, {
          layers: [PINS_CIRCLE_LAYER_ID],
        });
        if (overlappingPins.length > 0) {
          return;
        }
        const feature = event.features?.[0] as
          { properties?: Record<string, unknown> | null } | undefined;
        const clickedHex = feature?.properties?.h3Index;
        if (typeof clickedHex !== "string") return;
        const match = cellsRef.current.find((c) => c.h3Index === clickedHex);
        if (match) {
          onSelectRef.current(match);
        }
      });

      let lastHoveredHex = "";
      map.on("mousemove", FILL_LAYER_ID, (event) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = event.features?.[0] as
          { properties?: Record<string, unknown> | null } | undefined;
        const hoveredHex =
          typeof feature?.properties?.h3Index === "string" ? feature.properties.h3Index : "";
        if (hoveredHex !== lastHoveredHex) {
          lastHoveredHex = hoveredHex;
          map.setFilter(HOVER_OUTLINE_LAYER_ID, ["==", ["get", "h3Index"], hoveredHex]);
        }
      });

      map.on("mouseleave", FILL_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
        if (lastHoveredHex !== "") {
          lastHoveredHex = "";
          map.setFilter(HOVER_OUTLINE_LAYER_ID, ["==", ["get", "h3Index"], ""]);
        }
      });

      map.addSource(PINS_SOURCE_ID, {
        type: "geojson",
        data: communityPinsToGeoJson(pinsRef.current),
      });

      map.addLayer({
        id: PINS_SELECTED_LAYER_ID,
        type: "circle",
        source: PINS_SOURCE_ID,
        filter: ["==", ["get", "id"], ""],
        paint: {
          "circle-radius": 13,
          "circle-color": "#241916",
          "circle-opacity": 0.2,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#241916",
        },
      });

      map.addLayer({
        id: PINS_CIRCLE_LAYER_ID,
        type: "circle",
        source: PINS_SOURCE_ID,
        paint: {
          "circle-radius": 8,
          "circle-color": ["get", "color"],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.on("click", PINS_CIRCLE_LAYER_ID, (event) => {
        const feature = event.features?.[0] as
          { properties?: Record<string, unknown> | null } | undefined;
        const clickedPinId = feature?.properties?.id;
        if (typeof clickedPinId !== "string") return;
        const match = pinsRef.current.find((p) => p.id === clickedPinId);
        if (match) {
          onSelectPinRef.current?.(match);
        }
      });

      map.on("mouseenter", PINS_CIRCLE_LAYER_ID, () => {
        map.getCanvas().style.cursor = "pointer";
      });

      map.on("mouseleave", PINS_CIRCLE_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
      });

      setMapReady(true);
    });

    return () => {
      setMapReady(false);
      hasFittedInitiallyRef.current = false;
      lastCellsKeyRef.current = "";
      map.remove();
      mapRef.current = null;
    };
  }, [mapboxToken]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const polySource = map.getSource(HEX_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined;
    if (polySource) {
      polySource.setData(polygonGeoJson);
    }

    const labelSource = map.getSource(LABEL_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined;
    if (labelSource) {
      labelSource.setData(labelGeoJson);
    }

    const pinsSource = map.getSource(PINS_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined;
    if (pinsSource) {
      pinsSource.setData(pinsGeoJson);
    }
  }, [labelGeoJson, mapReady, pinsGeoJson, polygonGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const selectedFilter: mapboxgl.FilterSpecification = [
      "==",
      ["get", "h3Index"],
      selectedHexId ?? "",
    ];
    map.setFilter(SELECTED_FILL_LAYER_ID, selectedFilter);
    map.setFilter(SELECTED_HALO_LAYER_ID, selectedFilter);
    map.setFilter(SELECTED_OUTLINE_LAYER_ID, selectedFilter);
    map.setFilter(SELECTED_LABEL_BADGE_LAYER_ID, selectedFilter);
    map.setFilter(SELECTED_LABEL_LAYER_ID, selectedFilter);
    map.setFilter(PINS_SELECTED_LAYER_ID, ["==", ["get", "id"], selectedPinId ?? ""]);
  }, [mapReady, selectedHexId, selectedPinId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const cellsKey = cells.map((cell) => cell.h3Index).join(",");
    const isInitial = !hasFittedInitiallyRef.current;
    const cellsChanged = cellsKey !== lastCellsKeyRef.current;
    const nonceChanged = fitBoundsNonce !== lastFitBoundsNonceRef.current;
    if (!isInitial && !cellsChanged && !nonceChanged) return;

    hasFittedInitiallyRef.current = true;
    lastCellsKeyRef.current = cellsKey;
    lastFitBoundsNonceRef.current = fitBoundsNonce;

    const bounds = computeCellsBounds(cells);
    if (bounds) {
      map.fitBounds(bounds, {
        padding: 48,
        maxZoom: 11.5,
        duration: isInitial ? 0 : 650,
      });
    } else {
      map.flyTo({
        center: [SAN_ANTONIO_DEFAULT_CENTER.lng, SAN_ANTONIO_DEFAULT_CENTER.lat],
        zoom: SAN_ANTONIO_DEFAULT_ZOOM,
        duration: isInitial ? 0 : 650,
      });
    }
  }, [cells, fitBoundsNonce, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyToTarget) return;
    if (flyToTarget.nonce === lastFlyNonceRef.current) return;
    lastFlyNonceRef.current = flyToTarget.nonce;
    map.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 12.2,
      duration: 850,
    });
  }, [flyToTarget, mapReady]);

  if (!mapboxToken || webglUnavailable) {
    return (
      <SvgFallbackHexMap
        cells={cells}
        selectedHexId={selectedHexId}
        onSelectHex={onSelectHex}
        flyToTarget={flyToTarget}
        communityPins={communityPins}
        communityPinsCount={communityPinsCount}
        showCommunityPins={showCommunityPins}
        onToggleCommunityPins={onToggleCommunityPins}
        selectedPinId={selectedPinId}
        onSelectCommunityPin={onSelectCommunityPin}
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface-container-low shadow-xs ring-1 ring-inset ring-light-outline-variant/40">
      <div className="relative min-h-[360px] flex-1 lg:min-h-[480px]">
        <div
          ref={containerRef}
          className="h-full w-full"
          aria-label="Interactive neighborhood map of Greater San Antonio"
        />
        <FloatingMapOverlays
          showCommunityPins={showCommunityPins}
          onToggleCommunityPins={onToggleCommunityPins}
          communityPinsCount={communityPinsCount}
          showLegend={showCommunityPins && communityPins.length > 0}
        />
      </div>
    </div>
  );
}
