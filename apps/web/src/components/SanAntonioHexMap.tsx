"use client";

import {
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_CATEGORY_META,
  communityPinsToGeoJson,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  type AggregatedH3Cell,
  type CommunityPin,
  type LatLng,
} from "@second-home/shared";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { NeighborhoodSummary } from "@/lib/explorerHelpers";

export type MapFlyToTarget = LatLng & {
  zoom?: number;
  nonce?: number;
};

export type SanAntonioHexMapProps = {
  cells: readonly AggregatedH3Cell[];
  neighborhoods: readonly NeighborhoodSummary[];
  selectedNeighborhoodName: string | null;
  onSelectNeighborhood: (neighborhood: NeighborhoodSummary) => void;
  flyToTarget?: MapFlyToTarget | null;
  fitBoundsNonce?: number;
  communityPins?: readonly CommunityPin[];
  communityPinsCount?: number;
  showCommunityPins?: boolean;
  onToggleCommunityPins?: () => void;
  selectedPinId?: string | null;
  onSelectCommunityPin?: (pin: CommunityPin) => void;
};

const BUBBLES_SOURCE_ID = "neighborhood-bubbles-source";
const BUBBLES_CIRCLE_LAYER_ID = "neighborhood-bubbles-circle";
const BUBBLES_HOVER_LAYER_ID = "neighborhood-bubbles-hover";
const BUBBLES_SELECTED_HALO_LAYER_ID = "neighborhood-bubbles-selected-halo";
const BUBBLES_SELECTED_CIRCLE_LAYER_ID = "neighborhood-bubbles-selected-circle";
const BUBBLES_LABEL_LAYER_ID = "neighborhood-bubbles-label";
const BUBBLES_SELECTED_LABEL_LAYER_ID = "neighborhood-bubbles-selected-label";
const BUBBLES_CAPTION_LAYER_ID = "neighborhood-bubbles-caption";
const BUBBLES_SELECTED_CAPTION_LAYER_ID = "neighborhood-bubbles-selected-caption";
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

function neighborhoodsToGeoJson(neighborhoods: readonly NeighborhoodSummary[]) {
  return {
    type: "FeatureCollection" as const,
    features: neighborhoods.map((n) => ({
      type: "Feature" as const,
      id: n.name,
      properties: {
        name: n.name,
        householdCount: n.householdCount,
      },
      geometry: {
        type: "Point" as const,
        coordinates: [n.center.lng, n.center.lat],
      },
    })),
  };
}

function computeNeighborhoodBounds(
  neighborhoods: readonly NeighborhoodSummary[],
  cells: readonly AggregatedH3Cell[],
): mapboxgl.LngLatBounds | null {
  if (neighborhoods.length === 0 && cells.length === 0) {
    return null;
  }
  const bounds = new mapboxgl.LngLatBounds();
  let hasPoint = false;

  for (const n of neighborhoods) {
    bounds.extend([n.center.lng, n.center.lat]);
    hasPoint = true;
  }
  if (!hasPoint) {
    for (const cell of cells) {
      bounds.extend([cell.center.lng, cell.center.lat]);
      hasPoint = true;
    }
  }

  return hasPoint ? bounds : null;
}

function bubbleRadiusExpression(scale = 1): mapboxgl.ExpressionSpecification {
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    8.5,
    [
      "interpolate",
      ["linear"],
      ["get", "householdCount"],
      2,
      14 * scale,
      20,
      19 * scale,
      55,
      25 * scale,
      100,
      31 * scale,
    ],
    12,
    [
      "interpolate",
      ["linear"],
      ["get", "householdCount"],
      2,
      20 * scale,
      20,
      27 * scale,
      55,
      35 * scale,
      100,
      44 * scale,
    ],
  ];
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
          className="pointer-events-none absolute bottom-3 left-3 z-10 hidden max-w-[calc(100%-15rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest/95 px-3 py-1.5 shadow-xs backdrop-blur-xs sm:flex"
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
        aria-label="Bubble size scale"
        className="pointer-events-none absolute bottom-8 right-3 z-10 hidden items-center gap-2 whitespace-nowrap rounded-full border border-light-outline-variant bg-light-surface-container-lowest/95 px-3.5 py-1.5 shadow-xs backdrop-blur-xs sm:flex"
      >
        <span className="font-label text-xs text-light-on-surface-variant">Fewer</span>
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full border border-white bg-[#D46B4C] ring-1 ring-[#6E1E08]/20" />
          <span className="h-3.5 w-3.5 rounded-full border border-white bg-[#B84A27] ring-1 ring-[#6E1E08]/25" />
          <span className="h-4.5 w-4.5 rounded-full border border-white bg-[#7C240B]" />
        </span>
        <span className="font-label text-xs text-light-on-surface-variant">More homes</span>
      </div>
    </>
  );
}

function SvgFallbackHexMap({
  neighborhoods,
  selectedNeighborhoodName,
  onSelectNeighborhood,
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
          aria-label="Greater San Antonio neighborhood community map"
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

          {/* Proportional Area Bubbles */}
          {neighborhoods.map((neighborhood) => {
            const pt = projectToSvg(neighborhood.center.lat, neighborhood.center.lng);
            const isSelected = neighborhood.name === selectedNeighborhoodName;
            const r = Math.min(34, Math.max(15, 11 + Math.sqrt(neighborhood.householdCount) * 2.2));
            return (
              <g
                key={neighborhood.name}
                transform={`translate(${pt.x}, ${pt.y})`}
                onClick={() => onSelectNeighborhood(neighborhood)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectNeighborhood(neighborhood);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`${neighborhood.householdCount} households near ${neighborhood.name}`}
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                {isSelected ? (
                  <circle r={r + 4} fill="none" stroke="#973311" strokeWidth="2" opacity="0.45" />
                ) : null}
                <circle
                  r={r}
                  fill={
                    isSelected
                      ? "#7C240B"
                      : neighborhood.householdCount >= 55
                        ? "#973311"
                        : "#D46B4C"
                  }
                  fillOpacity={1}
                  stroke="#FFFFFF"
                  strokeWidth={isSelected ? 2.8 : 2.4}
                />
                <text
                  y={4.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="12.5"
                  fontWeight="700"
                  fontFamily="var(--font-jetbrains-mono), monospace"
                  className="pointer-events-none"
                >
                  {neighborhood.householdCount}
                </text>
                {isZoomedIn || isSelected || neighborhood.householdCount >= 25 ? (
                  <text
                    y={r + 13}
                    textAnchor="middle"
                    fill="#241916"
                    stroke="#FFF8F6"
                    strokeWidth="3.5"
                    paintOrder="stroke"
                    fontSize="10.5"
                    fontWeight={isSelected ? "700" : "600"}
                    className="pointer-events-none"
                  >
                    {neighborhood.name}
                  </text>
                ) : null}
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
      </div>
    </div>
  );
}

export function SanAntonioHexMap({
  cells,
  neighborhoods,
  selectedNeighborhoodName,
  onSelectNeighborhood,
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

  const cellsRef = useRef(cells);
  const neighborhoodsRef = useRef(neighborhoods);
  const onSelectNeighborhoodRef = useRef(onSelectNeighborhood);
  const pinsRef = useRef(communityPins);
  const onSelectPinRef = useRef(onSelectCommunityPin);
  const hasFittedInitiallyRef = useRef(false);
  const lastNeighborhoodsKeyRef = useRef("");

  useEffect(() => {
    cellsRef.current = cells;
    neighborhoodsRef.current = neighborhoods;
    onSelectNeighborhoodRef.current = onSelectNeighborhood;
    pinsRef.current = communityPins;
    onSelectPinRef.current = onSelectCommunityPin;
  }, [cells, communityPins, neighborhoods, onSelectNeighborhood, onSelectCommunityPin]);

  const bubblesGeoJson = useMemo(() => neighborhoodsToGeoJson(neighborhoods), [neighborhoods]);
  const pinsGeoJson = useMemo(() => communityPinsToGeoJson(communityPins), [communityPins]);
  const neighborhoodsKey = useMemo(
    () => neighborhoods.map((n) => `${n.name}:${n.householdCount}`).join(","),
    [neighborhoods],
  );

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

      map.addSource(BUBBLES_SOURCE_ID, {
        type: "geojson",
        data: neighborhoodsToGeoJson(neighborhoodsRef.current),
      });

      // Base solid high-contrast terracotta bubbles (separates cleanly from streets-v12 orange highways)
      map.addLayer({
        id: BUBBLES_CIRCLE_LAYER_ID,
        type: "circle",
        source: BUBBLES_SOURCE_ID,
        paint: {
          "circle-radius": bubbleRadiusExpression(1),
          "circle-color": [
            "interpolate",
            ["linear"],
            ["get", "householdCount"],
            2,
            "#D46B4C",
            25,
            "#B84A27",
            60,
            "#973311",
            105,
            "#7C240B",
          ],
          "circle-opacity": 1,
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 2.4,
          "circle-stroke-opacity": 1,
        },
      });

      // Hover ring
      map.addLayer({
        id: BUBBLES_HOVER_LAYER_ID,
        type: "circle",
        source: BUBBLES_SOURCE_ID,
        filter: ["==", ["get", "name"], ""],
        paint: {
          "circle-radius": bubbleRadiusExpression(1.1),
          "circle-color": "rgba(151, 51, 17, 0.08)",
          "circle-stroke-color": "#973311",
          "circle-stroke-width": 2,
          "circle-stroke-opacity": 0.55,
        },
      });

      // Selected outer ring + deep sienna fill
      map.addLayer({
        id: BUBBLES_SELECTED_HALO_LAYER_ID,
        type: "circle",
        source: BUBBLES_SOURCE_ID,
        filter: ["==", ["get", "name"], ""],
        paint: {
          "circle-radius": bubbleRadiusExpression(1.16),
          "circle-color": "rgba(151, 51, 17, 0)",
          "circle-stroke-color": "#973311",
          "circle-stroke-width": 2.4,
          "circle-stroke-opacity": 0.5,
        },
      });

      map.addLayer({
        id: BUBBLES_SELECTED_CIRCLE_LAYER_ID,
        type: "circle",
        source: BUBBLES_SOURCE_ID,
        filter: ["==", ["get", "name"], ""],
        paint: {
          "circle-radius": bubbleRadiusExpression(1.06),
          "circle-color": "#6E1E08",
          "circle-opacity": 1,
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 3,
        },
      });

      // Centered household count inside each bubble
      map.addLayer({
        id: BUBBLES_LABEL_LAYER_ID,
        type: "symbol",
        source: BUBBLES_SOURCE_ID,
        layout: {
          "text-field": ["to-string", ["get", "householdCount"]],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8.5, 11.5, 12, 13.5],
          "text-justify": "center",
          "text-anchor": "center",
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#FFFFFF",
        },
      });

      map.addLayer({
        id: BUBBLES_SELECTED_LABEL_LAYER_ID,
        type: "symbol",
        source: BUBBLES_SOURCE_ID,
        filter: ["==", ["get", "name"], ""],
        layout: {
          "text-field": ["to-string", ["get", "householdCount"]],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8.5, 12.5, 12, 14.5],
          "text-justify": "center",
          "text-anchor": "center",
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#FFFFFF",
        },
      });

      // Neighborhood name caption directly below each bubble (scaled offset clears every circle size!)
      map.addLayer({
        id: BUBBLES_CAPTION_LAYER_ID,
        type: "symbol",
        source: BUBBLES_SOURCE_ID,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Open Sans Semibold", "Arial Unicode MS Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8.5, 10.5, 12, 12],
          "text-anchor": "top",
          "text-offset": [
            "interpolate",
            ["linear"],
            ["get", "householdCount"],
            2,
            ["literal", [0, 1.9]],
            25,
            ["literal", [0, 2.5]],
            60,
            ["literal", [0, 3.25]],
            105,
            ["literal", [0, 4.05]],
          ],
          "text-max-width": 10,
          "text-padding": 2,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#241916",
          "text-halo-color": "rgba(255, 248, 246, 0.96)",
          "text-halo-width": 2.2,
        },
      });

      map.addLayer({
        id: BUBBLES_SELECTED_CAPTION_LAYER_ID,
        type: "symbol",
        source: BUBBLES_SOURCE_ID,
        filter: ["==", ["get", "name"], ""],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8.5, 11.5, 12, 13],
          "text-anchor": "top",
          "text-offset": [
            "interpolate",
            ["linear"],
            ["get", "householdCount"],
            2,
            ["literal", [0, 2.3]],
            25,
            ["literal", [0, 2.95]],
            60,
            ["literal", [0, 3.75]],
            105,
            ["literal", [0, 4.6]],
          ],
          "text-max-width": 12,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#973311",
          "text-halo-color": "rgba(255, 248, 246, 0.98)",
          "text-halo-width": 2.4,
        },
      });

      const handleNeighborhoodClick = (event: mapboxgl.MapLayerMouseEvent) => {
        const overlappingPins = map.queryRenderedFeatures(event.point, {
          layers: [PINS_CIRCLE_LAYER_ID],
        });
        if (overlappingPins.length > 0) {
          return;
        }
        const feature = event.features?.[0] as
          { properties?: Record<string, unknown> | null } | undefined;
        const clickedName = feature?.properties?.name;
        if (typeof clickedName !== "string") return;
        const match = neighborhoodsRef.current.find((n) => n.name === clickedName);
        if (match) {
          onSelectNeighborhoodRef.current(match);
        }
      };

      map.on("click", BUBBLES_CIRCLE_LAYER_ID, handleNeighborhoodClick);
      map.on("click", BUBBLES_CAPTION_LAYER_ID, handleNeighborhoodClick);

      map.on("mouseenter", BUBBLES_CAPTION_LAYER_ID, () => {
        map.getCanvas().style.cursor = "pointer";
      });

      map.on("mouseleave", BUBBLES_CAPTION_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
      });

      let lastHoveredName = "";
      map.on("mousemove", BUBBLES_CIRCLE_LAYER_ID, (event) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = event.features?.[0] as
          { properties?: Record<string, unknown> | null } | undefined;
        const hoveredName =
          typeof feature?.properties?.name === "string" ? feature.properties.name : "";
        if (hoveredName !== lastHoveredName) {
          lastHoveredName = hoveredName;
          map.setFilter(BUBBLES_HOVER_LAYER_ID, ["==", ["get", "name"], hoveredName]);
        }
      });

      map.on("mouseleave", BUBBLES_CIRCLE_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
        if (lastHoveredName !== "") {
          lastHoveredName = "";
          map.setFilter(BUBBLES_HOVER_LAYER_ID, ["==", ["get", "name"], ""]);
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
      lastNeighborhoodsKeyRef.current = "";
      map.remove();
      mapRef.current = null;
    };
  }, [mapboxToken]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const bubblesSource = map.getSource(BUBBLES_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined;
    if (bubblesSource) {
      bubblesSource.setData(bubblesGeoJson);
    }

    const pinsSource = map.getSource(PINS_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined;
    if (pinsSource) {
      pinsSource.setData(pinsGeoJson);
    }
  }, [bubblesGeoJson, mapReady, pinsGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const selectedFilter: mapboxgl.FilterSpecification = [
      "==",
      ["get", "name"],
      selectedNeighborhoodName ?? "",
    ];
    const unselectedFilter: mapboxgl.FilterSpecification = [
      "!=",
      ["get", "name"],
      selectedNeighborhoodName ?? "",
    ];
    map.setFilter(BUBBLES_LABEL_LAYER_ID, unselectedFilter);
    map.setFilter(BUBBLES_CAPTION_LAYER_ID, unselectedFilter);
    map.setFilter(BUBBLES_SELECTED_HALO_LAYER_ID, selectedFilter);
    map.setFilter(BUBBLES_SELECTED_CIRCLE_LAYER_ID, selectedFilter);
    map.setFilter(BUBBLES_SELECTED_LABEL_LAYER_ID, selectedFilter);
    map.setFilter(BUBBLES_SELECTED_CAPTION_LAYER_ID, selectedFilter);
    map.setFilter(PINS_SELECTED_LAYER_ID, ["==", ["get", "id"], selectedPinId ?? ""]);
  }, [mapReady, selectedNeighborhoodName, selectedPinId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || neighborhoods.length === 0) return;

    const isInitialFit = !hasFittedInitiallyRef.current;
    const changed = lastNeighborhoodsKeyRef.current !== neighborhoodsKey;
    lastNeighborhoodsKeyRef.current = neighborhoodsKey;

    if (!isInitialFit && !changed) {
      return;
    }

    const bounds = computeNeighborhoodBounds(neighborhoods, cells);
    if (!bounds) return;

    hasFittedInitiallyRef.current = true;
    map.fitBounds(bounds, {
      padding: { top: 72, right: 72, bottom: 80, left: 72 },
      maxZoom: 11.2,
      duration: isInitialFit ? 0 : 750,
    });
  }, [cells, mapReady, neighborhoods, neighborhoodsKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || fitBoundsNonce === 0) return;
    const bounds = computeNeighborhoodBounds(neighborhoodsRef.current, cellsRef.current);
    if (!bounds) {
      map.flyTo({
        center: [SAN_ANTONIO_DEFAULT_CENTER.lng, SAN_ANTONIO_DEFAULT_CENTER.lat],
        zoom: SAN_ANTONIO_DEFAULT_ZOOM,
        duration: 750,
      });
      return;
    }
    map.fitBounds(bounds, {
      padding: { top: 72, right: 72, bottom: 80, left: 72 },
      maxZoom: 11.2,
      duration: 750,
    });
  }, [fitBoundsNonce, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyToTarget) return;
    map.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 11.6,
      duration: 850,
    });
  }, [flyToTarget, mapReady]);

  if (!mapboxToken || webglUnavailable) {
    return (
      <SvgFallbackHexMap
        cells={cells}
        neighborhoods={neighborhoods}
        selectedNeighborhoodName={selectedNeighborhoodName}
        onSelectNeighborhood={onSelectNeighborhood}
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
    <div className="flex h-full w-full flex-col justify-between overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface-container-low">
      <div className="relative min-h-[380px] flex-1 overflow-hidden lg:min-h-[520px]">
        <div
          ref={containerRef}
          className="h-full w-full"
          aria-label="Interactive Greater San Antonio community bubble map"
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
