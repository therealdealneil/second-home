"use client";

import {
  h3CellsToGeoJson,
  h3CellsToLabelPointsGeoJson,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  SAN_ANTONIO_NEIGHBORHOODS,
  type AggregatedH3Cell,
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
};

const HEX_SOURCE_ID = "h3-density-polygons";
const LABEL_SOURCE_ID = "h3-density-labels";
const FILL_LAYER_ID = "h3-density-fill";
const OUTLINE_LAYER_ID = "h3-density-outline";
const SELECTED_OUTLINE_LAYER_ID = "h3-density-selected-outline";
const LABEL_LAYER_ID = "h3-density-count-labels";

const SVG_BOUNDS = {
  minLng: -98.88,
  maxLng: -98.02,
  minLat: 29.18,
  maxLat: 29.86,
  width: 860,
  height: 620,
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
  if (count >= 15) return "#c2410c";
  if (count >= 8) return "#ea580c";
  if (count >= 4) return "#f97316";
  return "#fdba74";
}

function SvgFallbackHexMap({
  cells,
  selectedHexId,
  onSelectHex,
  flyToTarget,
  mapboxConfigured,
}: SanAntonioHexMapProps & { mapboxConfigured: boolean }) {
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
    <div className="relative h-full w-full overflow-hidden rounded-2xl bg-slate-900 text-white">
      <svg
        viewBox={viewBox}
        className="h-full w-full select-none transition-all duration-500"
        role="img"
        aria-label="Greater San Antonio H3 neighborhood density map"
      >
        <defs>
          <radialGradient id="sa-glow" cx="50%" cy="48%" r="58%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </radialGradient>
        </defs>
        <rect
          x="0"
          y="0"
          width={SVG_BOUNDS.width}
          height={SVG_BOUNDS.height}
          fill="url(#sa-glow)"
        />

        {/* Subtle corridor grid */}
        {[140, 280, 420, 560, 700].map((x) => (
          <line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={SVG_BOUNDS.height} stroke="#1e293b" />
        ))}
        {[120, 240, 360, 480].map((y) => (
          <line key={`hy-${y}`} x1={0} y1={y} x2={SVG_BOUNDS.width} y2={y} stroke="#1e293b" />
        ))}

        {/* San Antonio neighborhood reference labels */}
        {SAN_ANTONIO_NEIGHBORHOODS.map((area) => {
          const pt = projectToSvg(area.lat, area.lng);
          return (
            <g key={area.name} transform={`translate(${pt.x}, ${pt.y})`}>
              <circle r="3" fill="#64748b" opacity="0.65" />
              <text
                y="-8"
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="11"
                fontWeight="500"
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
              className="cursor-pointer focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
            >
              <polygon
                points={points}
                fill={fillColorForCount(cell.householdCount)}
                fillOpacity={isSelected ? 0.88 : 0.68}
                stroke={isSelected ? "#ffffff" : "#fed7aa"}
                strokeWidth={isSelected ? 2.6 : 1.2}
              />
              <text
                x={centerPt.x}
                y={centerPt.y + 4}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="12"
                fontWeight="700"
                className="pointer-events-none"
              >
                {cell.householdCount}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-slate-950/80 px-2.5 py-1 text-xs text-slate-300 backdrop-blur">
        {mapboxConfigured ? "Interactive vector fallback" : "San Antonio H3 Preview Map"}
      </div>
    </div>
  );
}

export function SanAntonioHexMap({
  cells,
  selectedHexId,
  onSelectHex,
  flyToTarget,
}: SanAntonioHexMapProps) {
  const mapboxToken = (process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "").trim();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const cellsRef = useRef(cells);
  const onSelectRef = useRef(onSelectHex);

  useEffect(() => {
    cellsRef.current = cells;
    onSelectRef.current = onSelectHex;
  }, [cells, onSelectHex]);

  const polygonGeoJson = useMemo(() => h3CellsToGeoJson(cells), [cells]);
  const labelGeoJson = useMemo(() => h3CellsToLabelPointsGeoJson(cells), [cells]);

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
        style: "mapbox://styles/mapbox/light-v11",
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
        // Keep map interactive if a secondary tile hiccups after initial style load.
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
            "#fdba74",
            5,
            "#f97316",
            10,
            "#ea580c",
            18,
            "#c2410c",
          ],
          "fill-opacity": 0.68,
        },
      });

      map.addLayer({
        id: OUTLINE_LAYER_ID,
        type: "line",
        source: HEX_SOURCE_ID,
        paint: {
          "line-color": "#9a3412",
          "line-width": 1.4,
          "line-opacity": 0.85,
        },
      });

      map.addLayer({
        id: SELECTED_OUTLINE_LAYER_ID,
        type: "line",
        source: HEX_SOURCE_ID,
        filter: ["==", ["get", "h3Index"], ""],
        paint: {
          "line-color": "#0f172a",
          "line-width": 3,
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
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#7c2d12",
          "text-halo-width": 1.5,
        },
      });

      map.on("click", FILL_LAYER_ID, (event) => {
        const feature = event.features?.[0] as
          { properties?: Record<string, unknown> | null } | undefined;
        const clickedHex = feature?.properties?.h3Index;
        if (typeof clickedHex !== "string") return;
        const match = cellsRef.current.find((c) => c.h3Index === clickedHex);
        if (match) {
          onSelectRef.current(match);
        }
      });

      map.on("mouseenter", FILL_LAYER_ID, () => {
        map.getCanvas().style.cursor = "pointer";
      });

      map.on("mouseleave", FILL_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
      });

      setMapReady(true);
    });

    return () => {
      setMapReady(false);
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
  }, [labelGeoJson, mapReady, polygonGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setFilter(SELECTED_OUTLINE_LAYER_ID, ["==", ["get", "h3Index"], selectedHexId ?? ""]);
  }, [mapReady, selectedHexId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyToTarget) return;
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
        mapboxConfigured={Boolean(mapboxToken)}
      />
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl bg-slate-100">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Interactive Mapbox H3 neighborhood map of Greater San Antonio"
      />
      {cells.length > 0 ? (
        <div
          role="group"
          aria-label="Select neighborhood cluster"
          className="pointer-events-auto absolute bottom-3 left-3 flex max-h-24 max-w-[calc(100%-4.5rem)] flex-wrap gap-1.5 overflow-y-auto"
        >
          {cells.map((cell) => {
            const isSelected = cell.h3Index === selectedHexId;
            return (
              <button
                key={cell.h3Index}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectHex(cell)}
                className={`pointer-events-auto rounded-lg px-2.5 py-1 text-xs font-medium shadow-sm backdrop-blur transition focus-visible:outline-2 focus-visible:outline-orange-500 ${
                  isSelected
                    ? "bg-slate-900 text-white"
                    : "bg-white/90 text-slate-800 hover:bg-white"
                }`}
              >
                {cell.neighborhoodName} ({cell.householdCount})
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
