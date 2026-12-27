import { Ionicons } from "@expo/vector-icons";
import {
  COMMUNITY_PIN_CATEGORY_META,
  COMMUNITY_PIN_LABEL_MIN_ZOOM,
  DISCOVERY_PIN_LABEL_MIN_ZOOM,
  GUJARAT_PIN_LABEL_MIN_ZOOM,
  MAP_CLUSTER_MAX_ZOOM,
  MAP_CLUSTER_RADIUS,
  MAP_PIN_PALETTE,
  MAX_MATCH_RESULTS,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  buildBlurredPinsGeoJSON,
  buildDiscoveryPinsGeoJSON,
  buildGujaratPinsGeoJSON,
  createCirclePolygonGeoJSON,
  extractUniqueHouseholdIdsFromFeatures,
  getShortHouseholdLabel,
  haversineDistanceMeters,
  shouldOpenClusterPicker,
  type CommunityPin,
  type GujaratProjectedPin,
  type HouseholdConnectionBadge,
  type LatLng,
  type MapRegion,
  type MatchedHouseholdPin,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
} from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { MemberAvatar } from "@/components/MemberAvatar";
import {
  getMapboxPublicToken,
  hasNativeMapboxModule,
  loadMapboxModule,
  type MapboxModule,
} from "@/lib/mapbox";
import { COLORS, RADII, TYPOGRAPHY } from "@/theme/tokens";

type CameraRef = ComponentRef<MapboxModule["Camera"]>;
type ShapeSourceRef = ComponentRef<MapboxModule["ShapeSource"]>;
type ShapeSourcePressEvent = Parameters<
  NonNullable<ComponentProps<MapboxModule["ShapeSource"]>["onPress"]>
>[0];
type MapIdleState = Parameters<
  NonNullable<ComponentProps<MapboxModule["MapView"]>["onMapIdle"]>
>[0];

// Keep the existing streets-v12 basemap unchanged per user request.
const DEFAULT_STYLE_URL = "mapbox://styles/mapbox/streets-v12";

const CONNECTION_BADGE_VISUALS: Record<
  Exclude<HouseholdConnectionBadge, null>,
  {
    ringColor: string;
    dotBg: string;
    icon: ComponentProps<typeof Ionicons>["name"];
    label: string;
  }
> = {
  known_friend: { ringColor: "#4F46E5", dotBg: "#4F46E5", icon: "people", label: "Friend" },
  connected: { ringColor: "#16A34A", dotBg: "#16A34A", icon: "checkmark", label: "Connected" },
  incoming_pending: { ringColor: "#0284C7", dotBg: "#0284C7", icon: "mail", label: "Request" },
  outgoing_pending: {
    ringColor: COLORS.subtle,
    dotBg: COLORS.subtle,
    icon: "time",
    label: "Sent",
  },
};

export type MapCameraTarget = {
  center: LatLng;
  zoomLevel: number;
  key: number;
  animationMode?: "easeTo" | "flyTo";
  animationDuration?: number;
};

export type MapSyncCamera = {
  center: LatLng;
  zoomLevel: number;
  key: string;
  region?: MapRegion;
  animationMode?: "easeTo" | "flyTo";
  animationDuration?: number;
};

export type MapClusterPressPayload = {
  householdIds: string[];
  region: MapRegion;
};

export type MapCanvasProps = {
  mapRegion?: MapRegion;
  cameraTarget?: MapCameraTarget;
  syncCamera?: MapSyncCamera | null;
  privacyRing?: { center: LatLng; radiusMiles: number } | null;
  originAnchor?: { center: LatLng; label: string } | null;
  blurredPins?: readonly MatchedHouseholdPin[];
  onPressBlurredPin?: (householdId: string) => void;
  discoveryPins?: readonly MatchedHouseholdPin[];
  gujaratPins?: readonly GujaratProjectedPin[];
  connectionBadgesByHouseholdId?: Readonly<Record<string, HouseholdConnectionBadge>>;
  selectedHouseholdId?: string | null;
  onPressDiscoveryPin?: (householdId: string) => void;
  onPressCluster?: (payload: MapClusterPressPayload) => void;
  communityPins?: readonly CommunityPin[];
  selectedCommunityPinId?: string | null;
  onPressCommunityPin?: (pinId: string) => void;
  interactiveDragAdjust?: boolean;
  onMapIdleCenterChange?: (center: LatLng) => void;
};

const DEFAULT_CAMERA_TARGET: MapCameraTarget = {
  center: SAN_ANTONIO_DEFAULT_CENTER,
  zoomLevel: SAN_ANTONIO_DEFAULT_ZOOM,
  key: 0,
};

function isClusterFeature(feature: { properties?: Record<string, unknown> | null }): boolean {
  return feature.properties?.cluster === true;
}

function readFeatureStringProp(
  feature: { properties?: Record<string, unknown> | null },
  key: string,
): string | null {
  const value = feature.properties?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readFeaturePointCoordinates(feature: {
  geometry?: { type?: string; coordinates?: unknown } | null;
}): [number, number] | null {
  if (feature.geometry?.type !== "Point" || !Array.isArray(feature.geometry.coordinates)) {
    return null;
  }
  const lng = feature.geometry.coordinates[0];
  const lat = feature.geometry.coordinates[1];
  if (typeof lng !== "number" || typeof lat !== "number") {
    return null;
  }
  return [lng, lat];
}

export function MapCanvas({
  mapRegion = "san_antonio",
  cameraTarget = DEFAULT_CAMERA_TARGET,
  syncCamera = null,
  privacyRing = null,
  originAnchor = null,
  blurredPins = [],
  onPressBlurredPin,
  discoveryPins = [],
  gujaratPins = [],
  connectionBadgesByHouseholdId,
  selectedHouseholdId = null,
  onPressDiscoveryPin,
  onPressCluster,
  communityPins = [],
  selectedCommunityPinId = null,
  onPressCommunityPin,
  interactiveDragAdjust = false,
  onMapIdleCenterChange,
}: MapCanvasProps) {
  const token = getMapboxPublicToken();
  const hasNative = hasNativeMapboxModule();
  const mapbox = useMemo(() => (token ? loadMapboxModule() : null), [token]);
  const [tokenReady, setTokenReady] = useState(false);
  const [cameraMounted, setCameraMounted] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(cameraTarget.zoomLevel);

  const cameraRef = useRef<CameraRef | null>(null);
  const discoverySourceRef = useRef<ShapeSourceRef | null>(null);
  const gujaratSourceRef = useRef<ShapeSourceRef | null>(null);
  const blurredSourceRef = useRef<ShapeSourceRef | null>(null);

  const prevTargetKeyRef = useRef(0);
  const prevSyncKeyRef = useRef<string | null>(null);
  const prevSyncRegionRef = useRef<MapRegion | undefined>(syncCamera?.region);
  const lastProgrammaticCameraMsRef = useRef(0);
  const lastProgrammaticDurationRef = useRef(550);
  const userInteractedSinceProgrammaticRef = useRef(false);
  const lastIdleZoomRef = useRef<number | null>(cameraTarget.zoomLevel);
  const isMountedRef = useRef(true);
  const pressGenRef = useRef(0);

  const privacyRingRef = useRef(privacyRing);
  const interactiveDragAdjustRef = useRef(interactiveDragAdjust);
  const onMapIdleCenterChangeRef = useRef(onMapIdleCenterChange);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    pressGenRef.current += 1;
  }, [mapRegion]);

  useEffect(() => {
    privacyRingRef.current = privacyRing;
    interactiveDragAdjustRef.current = interactiveDragAdjust;
    onMapIdleCenterChangeRef.current = onMapIdleCenterChange;
  }, [interactiveDragAdjust, onMapIdleCenterChange, privacyRing]);

  const [initialCameraSettings] = useState(() => ({
    centerCoordinate: [cameraTarget.center.lng, cameraTarget.center.lat] as [number, number],
    zoomLevel: cameraTarget.zoomLevel,
  }));

  const setCameraNode = useCallback((node: CameraRef | null) => {
    cameraRef.current = node;
    setCameraMounted(node !== null);
  }, []);

  const easeCameraTo = useCallback(
    (
      coordinate: [number, number],
      zoomLevel: number,
      duration = 450,
      animationMode: "easeTo" | "flyTo" = "easeTo",
    ) => {
      if (!cameraRef.current) {
        return;
      }
      lastProgrammaticCameraMsRef.current = Date.now();
      lastProgrammaticDurationRef.current = duration;
      userInteractedSinceProgrammaticRef.current = false;
      lastIdleZoomRef.current = zoomLevel;
      setCurrentZoom(zoomLevel);
      cameraRef.current.setCamera({
        centerCoordinate: coordinate,
        zoomLevel,
        animationDuration: duration,
        animationMode,
      });
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    async function configureToken() {
      if (!mapbox || !token) {
        setTokenReady(false);
        return;
      }
      try {
        await Promise.resolve(mapbox.setAccessToken(token));
        if (!cancelled) {
          setTokenReady(true);
        }
      } catch {
        if (!cancelled) {
          setTokenReady(false);
        }
      }
    }

    void configureToken();
    return () => {
      cancelled = true;
    };
  }, [mapbox, token]);

  useEffect(() => {
    if (!tokenReady || !cameraMounted || !cameraRef.current) {
      return;
    }

    const targetChanged = cameraTarget.key > 0 && cameraTarget.key !== prevTargetKeyRef.current;
    const syncChanged = Boolean(syncCamera && syncCamera.key !== prevSyncKeyRef.current);
    const regionFlipped = Boolean(
      syncCamera?.region &&
      prevSyncRegionRef.current &&
      syncCamera.region !== prevSyncRegionRef.current,
    );

    prevTargetKeyRef.current = cameraTarget.key;
    prevSyncKeyRef.current = syncCamera?.key ?? null;
    prevSyncRegionRef.current = syncCamera?.region;

    const chosen = targetChanged ? cameraTarget : syncChanged ? syncCamera : null;
    if (!chosen) {
      return;
    }

    const shouldFlyForRegionFlip = !targetChanged && syncChanged && regionFlipped;
    const duration = chosen.animationDuration ?? (shouldFlyForRegionFlip ? 1150 : 550);
    const animationMode = chosen.animationMode ?? (shouldFlyForRegionFlip ? "flyTo" : "easeTo");

    lastProgrammaticCameraMsRef.current = Date.now();
    lastProgrammaticDurationRef.current = duration;
    userInteractedSinceProgrammaticRef.current = false;
    lastIdleZoomRef.current = chosen.zoomLevel;
    cameraRef.current.setCamera({
      centerCoordinate: [chosen.center.lng, chosen.center.lat],
      zoomLevel: chosen.zoomLevel,
      animationDuration: duration,
      animationMode,
    });
  }, [cameraMounted, cameraTarget, syncCamera, tokenReady]);

  const ringShape = useMemo(() => {
    if (!privacyRing) {
      return null;
    }
    return createCirclePolygonGeoJSON(privacyRing.center, privacyRing.radiusMiles);
  }, [privacyRing]);

  const discoveryPinsGeoJSON = useMemo(
    () => buildDiscoveryPinsGeoJSON(discoveryPins, connectionBadgesByHouseholdId),
    [connectionBadgesByHouseholdId, discoveryPins],
  );

  const gujaratPinsGeoJSON = useMemo(
    () => buildGujaratPinsGeoJSON(gujaratPins, connectionBadgesByHouseholdId),
    [connectionBadgesByHouseholdId, gujaratPins],
  );

  const blurredPinsGeoJSON = useMemo(() => buildBlurredPinsGeoJSON(blurredPins), [blurredPins]);

  const selectedDiscoveryEntry = useMemo(() => {
    if (mapRegion !== "san_antonio" || !selectedHouseholdId) {
      return null;
    }
    const index = discoveryPins.findIndex((pin) => pin.householdId === selectedHouseholdId);
    if (index === -1) {
      return null;
    }
    const pin = discoveryPins[index];
    return pin ? { pin, index } : null;
  }, [discoveryPins, mapRegion, selectedHouseholdId]);

  const selectedGujaratEntry = useMemo(() => {
    if (mapRegion !== "gujarat" || !selectedHouseholdId) {
      return null;
    }
    const index = gujaratPins.findIndex((pin) => pin.householdId === selectedHouseholdId);
    if (index === -1) {
      return null;
    }
    const pin = gujaratPins[index];
    return pin ? { pin, index } : null;
  }, [gujaratPins, mapRegion, selectedHouseholdId]);

  const originAnchorCoord = useMemo<[number, number] | null>(
    () => (originAnchor ? [originAnchor.center.lng, originAnchor.center.lat] : null),
    [originAnchor],
  );

  const ringCenterCoord = useMemo<[number, number] | null>(
    () => (privacyRing ? [privacyRing.center.lng, privacyRing.center.lat] : null),
    [privacyRing],
  );

  const handleCameraChanged = useCallback((mapState: MapIdleState) => {
    if (mapState.gestures?.isGestureActive) {
      userInteractedSinceProgrammaticRef.current = true;
    }
  }, []);

  const handleMapIdle = useCallback((mapState: MapIdleState) => {
    const zoom = mapState.properties.zoom;
    const prevZoom = lastIdleZoomRef.current;
    if (typeof zoom === "number") {
      lastIdleZoomRef.current = zoom;
      setCurrentZoom((prev) => (Math.abs(prev - zoom) >= 0.1 ? zoom : prev));
    }

    const hasUserGesture =
      mapState.gestures?.isGestureActive || userInteractedSinceProgrammaticRef.current;
    userInteractedSinceProgrammaticRef.current = false;

    if (!interactiveDragAdjustRef.current || !onMapIdleCenterChangeRef.current) {
      return;
    }
    if (
      Date.now() - lastProgrammaticCameraMsRef.current <
        lastProgrammaticDurationRef.current + 300 &&
      !hasUserGesture
    ) {
      return;
    }
    // Ignore pure pinch/double-tap zoom adjustments so zooming doesn't relocate the ring.
    if (typeof zoom === "number" && prevZoom !== null && Math.abs(zoom - prevZoom) > 0.15) {
      return;
    }

    const centerPos = mapState.properties.center;
    const lng = centerPos[0];
    const lat = centerPos[1];
    if (typeof lng !== "number" || typeof lat !== "number") {
      return;
    }
    const nextCenter = { lat, lng };
    const activeRing = privacyRingRef.current;
    if (activeRing && haversineDistanceMeters(activeRing.center, nextCenter) < 25) {
      return;
    }
    onMapIdleCenterChangeRef.current(nextCenter);
  }, []);

  const handleBlurredPinPress = useCallback(
    (householdId: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onPressBlurredPin?.(householdId);
    },
    [onPressBlurredPin],
  );

  const handleDiscoveryPinPress = useCallback(
    (householdId: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onPressDiscoveryPin?.(householdId);
    },
    [onPressDiscoveryPin],
  );

  const handleClusteredShapePress = useCallback(
    async (
      event: ShapeSourcePressEvent,
      source: ShapeSourceRef | null,
      region: MapRegion,
      fallbackBlurredId?: string,
    ) => {
      const feature = event.features[0];
      if (!feature) {
        return;
      }

      const gen = ++pressGenRef.current;

      if (isClusterFeature(feature)) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        const coords = readFeaturePointCoordinates(feature) ?? [
          event.coordinates.longitude,
          event.coordinates.latitude,
        ];
        let expansionZoom: number | null = null;
        if (source) {
          try {
            const rawZoom = await source.getClusterExpansionZoom(feature);
            expansionZoom = typeof rawZoom === "number" ? rawZoom : null;
          } catch {
            expansionZoom = null;
          }
        }
        if (!isMountedRef.current || gen !== pressGenRef.current) {
          return;
        }
        const activeZoom = lastIdleZoomRef.current ?? currentZoom;
        if (
          shouldOpenClusterPicker({
            currentZoom: activeZoom,
            expansionZoom,
            clusterMaxZoom: MAP_CLUSTER_MAX_ZOOM,
          })
        ) {
          let householdIds: string[] = [];
          if (source) {
            try {
              const leaves: unknown = await source.getClusterLeaves(feature, MAX_MATCH_RESULTS, 0);
              householdIds = extractUniqueHouseholdIdsFromFeatures(leaves);
            } catch {
              householdIds = [];
            }
          }
          if (!isMountedRef.current || gen !== pressGenRef.current) {
            return;
          }
          if (fallbackBlurredId !== undefined) {
            handleBlurredPinPress(householdIds[0] ?? fallbackBlurredId);
            return;
          }
          if (householdIds.length > 0) {
            onPressCluster?.({ householdIds, region });
          } else {
            easeCameraTo(coords, Math.min(activeZoom + 1.5, 16));
          }
          return;
        }
        easeCameraTo(coords, Math.min((expansionZoom ?? activeZoom + 1.5) + 0.5, 16));
        return;
      }

      if (fallbackBlurredId !== undefined) {
        const householdId = readFeatureStringProp(feature, "householdId");
        if (householdId) {
          handleBlurredPinPress(householdId);
        }
        return;
      }

      const householdIds = extractUniqueHouseholdIdsFromFeatures(event.features);
      if (householdIds.length > 1) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPressCluster?.({ householdIds, region });
      } else if (householdIds.length === 1 && householdIds[0]) {
        handleDiscoveryPinPress(householdIds[0]);
      }
    },
    [currentZoom, easeCameraTo, handleBlurredPinPress, handleDiscoveryPinPress, onPressCluster],
  );

  const handleDiscoverySourcePress = useCallback(
    (event: ShapeSourcePressEvent) => {
      void handleClusteredShapePress(event, discoverySourceRef.current, "san_antonio");
    },
    [handleClusteredShapePress],
  );

  const handleGujaratSourcePress = useCallback(
    (event: ShapeSourcePressEvent) => {
      void handleClusteredShapePress(event, gujaratSourceRef.current, "gujarat");
    },
    [handleClusteredShapePress],
  );

  const handleBlurredSourcePress = useCallback(
    (event: ShapeSourcePressEvent) => {
      void handleClusteredShapePress(
        event,
        blurredSourceRef.current,
        "san_antonio",
        blurredPins[0]?.householdId ?? "preview_cluster",
      );
    },
    [blurredPins, handleClusteredShapePress],
  );

  const displayFocus = syncCamera ?? cameraTarget;

  if (!mapbox || !token) {
    return (
      <View style={styles.fallbackContainer}>
        <View style={styles.fallbackGrid} />
        <View style={styles.fallbackCard}>
          <Text style={styles.fallbackEyebrow}>
            {mapRegion === "gujarat" ? "GUJARAT HOMETOWN MAP" : "SAN ANTONIO CORRIDOR MAP"}
          </Text>
          <Text style={styles.fallbackTitle}>
            {hasNative ? "Mapbox Public Token Needed" : "Development Build Required for Mapbox"}
          </Text>
          <Text style={styles.fallbackBody}>
            {hasNative && !token
              ? "Set EXPO_PUBLIC_MAPBOX_TOKEN in apps/mobile/.env to render live Mapbox vector tiles."
              : "Native Mapbox bindings are unavailable in this runtime (e.g., Expo Go). Run a Development Build (expo-dev-client) for interactive map rendering."}
          </Text>
          <Text style={styles.fallbackCoords}>
            Focal Point: {displayFocus.center.lat.toFixed(4)}, {displayFocus.center.lng.toFixed(4)}{" "}
            (z{displayFocus.zoomLevel})
          </Text>

          {privacyRing ? (
            <View style={styles.fallbackRingBadge}>
              <Ionicons name="shield-checkmark" size={14} color={COLORS.secondary} />
              <Text style={styles.fallbackRingText}>
                ~{privacyRing.radiusMiles.toFixed(1)} mi privacy ring active (
                {privacyRing.center.lat.toFixed(4)}, {privacyRing.center.lng.toFixed(4)})
              </Text>
            </View>
          ) : null}

          {blurredPins.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.fallbackPinsRow}
            >
              {blurredPins.slice(0, 8).map((pin, index) => (
                <Pressable
                  key={pin.householdId}
                  style={styles.fallbackPinPill}
                  onPress={() => handleBlurredPinPress(pin.householdId)}
                >
                  <View
                    style={[
                      styles.fallbackPinDot,
                      { backgroundColor: MAP_PIN_PALETTE[index % MAP_PIN_PALETTE.length] },
                    ]}
                  />
                  <Text style={styles.fallbackPinText}>
                    {pin.distanceMiles.toFixed(1)} mi · {pin.members.length} member
                    {pin.members.length !== 1 ? "s" : ""}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          {mapRegion === "gujarat" && gujaratPins.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.fallbackPinsRow}
            >
              {gujaratPins.slice(0, 8).map((pin, index) => {
                const badge = connectionBadgesByHouseholdId?.[pin.householdId] ?? null;
                const badgeVis = badge ? CONNECTION_BADGE_VISUALS[badge] : null;
                return (
                  <Pressable
                    key={pin.pinId}
                    style={[
                      styles.fallbackPinPill,
                      badgeVis && { borderColor: badgeVis.ringColor },
                    ]}
                    onPress={() => handleDiscoveryPinPress(pin.householdId)}
                  >
                    <View
                      style={[
                        styles.fallbackDiscoveryDot,
                        {
                          backgroundColor:
                            badgeVis?.dotBg ?? MAP_PIN_PALETTE[index % MAP_PIN_PALETTE.length],
                        },
                      ]}
                    />
                    <Text style={styles.fallbackPinText}>
                      {pin.displayLabel} · {pin.hometownDistrict}
                      {badgeVis ? ` · ${badgeVis.label}` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {mapRegion === "san_antonio" && discoveryPins.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.fallbackPinsRow}
            >
              {discoveryPins.slice(0, 8).map((pin, index) => {
                const badge = connectionBadgesByHouseholdId?.[pin.householdId] ?? null;
                const badgeVis = badge ? CONNECTION_BADGE_VISUALS[badge] : null;
                return (
                  <Pressable
                    key={pin.householdId}
                    style={[
                      styles.fallbackPinPill,
                      badgeVis && { borderColor: badgeVis.ringColor },
                    ]}
                    onPress={() => handleDiscoveryPinPress(pin.householdId)}
                  >
                    <View
                      style={[
                        styles.fallbackDiscoveryDot,
                        {
                          backgroundColor:
                            badgeVis?.dotBg ?? MAP_PIN_PALETTE[index % MAP_PIN_PALETTE.length],
                        },
                      ]}
                    />
                    <Text style={styles.fallbackPinText}>
                      {pin.displayLabel} · {pin.distanceMiles.toFixed(1)} mi
                      {badgeVis ? ` · ${badgeVis.label}` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {mapRegion === "san_antonio" && communityPins.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.fallbackPinsRow}
            >
              {communityPins.slice(0, 8).map((pin) => {
                const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
                return (
                  <Pressable
                    key={pin.id}
                    style={styles.fallbackPinPill}
                    onPress={() => onPressCommunityPin?.(pin.id)}
                  >
                    <View style={[styles.fallbackDiscoveryDot, { backgroundColor: meta.color }]} />
                    <Text style={styles.fallbackPinText}>
                      {pin.name} · {meta.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      </View>
    );
  }

  if (!tokenReady) {
    return <View style={styles.fallbackContainer} />;
  }

  const {
    MapView,
    Camera,
    ShapeSource,
    FillLayer,
    LineLayer,
    CircleLayer,
    SymbolLayer,
    MarkerView,
  } = mapbox;
  const activeSelectedId = selectedHouseholdId ?? "";
  const activeSelectedGujaratPinId = selectedGujaratEntry?.pin.pinId ?? "";
  const discoveryUnclusteredFilter: NonNullable<
    ComponentProps<MapboxModule["CircleLayer"]>["filter"]
  > = ["all", ["!", ["has", "point_count"]], ["!=", ["get", "householdId"], activeSelectedId]];
  const gujaratUnclusteredFilter: NonNullable<
    ComponentProps<MapboxModule["CircleLayer"]>["filter"]
  > = ["all", ["!", ["has", "point_count"]], ["!=", ["get", "pinId"], activeSelectedGujaratPinId]];

  return (
    <MapView
      style={styles.map}
      styleURL={DEFAULT_STYLE_URL}
      projection="mercator"
      scaleBarEnabled={false}
      onCameraChanged={handleCameraChanged}
      onMapIdle={handleMapIdle}
    >
      <Camera ref={setCameraNode} defaultSettings={initialCameraSettings} />

      {ringShape ? (
        <ShapeSource id="privacy-ring-source" shape={ringShape}>
          <FillLayer
            id="privacy-ring-fill"
            style={{
              fillColor: COLORS.secondary,
              fillOpacity: 0.14,
            }}
          />
          <LineLayer
            id="privacy-ring-outline"
            style={{
              lineColor: COLORS.secondary,
              lineWidth: 2.5,
              lineOpacity: 0.85,
            }}
          />
        </ShapeSource>
      ) : null}

      {ringCenterCoord ? (
        <MarkerView coordinate={ringCenterCoord} anchor={{ x: 0.5, y: 0.5 }} allowOverlap>
          <View style={styles.homeRingMarker}>
            <View style={styles.homeRingInner}>
              <Ionicons name="home" size={14} color="#FFFFFF" />
            </View>
          </View>
        </MarkerView>
      ) : null}

      {originAnchorCoord && originAnchor ? (
        <MarkerView coordinate={originAnchorCoord} anchor={{ x: 0.5, y: 0.5 }} allowOverlap>
          <View
            accessibilityLabel={`Your Gujarat hometown: ${originAnchor.label}`}
            style={styles.originAnchorMarker}
          >
            <View style={styles.originAnchorInner}>
              <Ionicons name="location" size={14} color="#FFFFFF" />
            </View>
          </View>
        </MarkerView>
      ) : null}

      {blurredPins.length > 0 ? (
        <ShapeSource
          ref={blurredSourceRef}
          id="blurred-pins-source"
          shape={blurredPinsGeoJSON}
          cluster
          clusterRadius={MAP_CLUSTER_RADIUS}
          clusterMaxZoomLevel={MAP_CLUSTER_MAX_ZOOM}
          onPress={handleBlurredSourcePress}
        >
          <CircleLayer
            id="blurred-clusters"
            filter={["has", "point_count"]}
            style={{
              circleColor: COLORS.primary,
              circleOpacity: 0.78,
              circleRadius: ["step", ["get", "point_count"], 18, 10, 22, 25, 26, 50, 30],
              circleStrokeWidth: 2,
              circleStrokeColor: COLORS.white,
            }}
          />
          <SymbolLayer
            id="blurred-cluster-count"
            filter={["has", "point_count"]}
            style={{
              textField: ["get", "point_count_abbreviated"],
              textSize: 13,
              textColor: COLORS.white,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
          <CircleLayer
            id="blurred-unclustered-point"
            filter={["!", ["has", "point_count"]]}
            style={{
              circleRadius: 13,
              circleColor: ["get", "pinColor"],
              circleOpacity: 0.65,
              circleBlur: 0.35,
              circleStrokeWidth: 2,
              circleStrokeColor: COLORS.white,
            }}
          />
        </ShapeSource>
      ) : null}

      {discoveryPins.length > 0 ? (
        <ShapeSource
          ref={discoverySourceRef}
          id="discovery-pins-source"
          shape={discoveryPinsGeoJSON}
          cluster
          clusterRadius={MAP_CLUSTER_RADIUS}
          clusterMaxZoomLevel={MAP_CLUSTER_MAX_ZOOM}
          onPress={handleDiscoverySourcePress}
        >
          <CircleLayer
            id="discovery-clusters"
            filter={["has", "point_count"]}
            style={{
              circleColor: COLORS.primary,
              circleOpacity: 0.94,
              circleRadius: ["step", ["get", "point_count"], 18, 10, 22, 25, 26, 50, 30],
              circleStrokeWidth: 2.5,
              circleStrokeColor: COLORS.white,
            }}
          />
          <SymbolLayer
            id="discovery-cluster-count"
            filter={["has", "point_count"]}
            style={{
              textField: ["get", "point_count_abbreviated"],
              textSize: 13,
              textColor: COLORS.white,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
          <CircleLayer
            id="discovery-unclustered-point"
            filter={discoveryUnclusteredFilter}
            style={{
              circleRadius: 12,
              circleColor: ["get", "pinColor"],
              circleStrokeWidth: 2.5,
              circleStrokeColor: COLORS.white,
            }}
          />
          <SymbolLayer
            id="discovery-unclustered-initial"
            filter={discoveryUnclusteredFilter}
            style={{
              textField: ["get", "initial"],
              textSize: 11,
              textColor: COLORS.white,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
          <SymbolLayer
            id="discovery-unclustered-label"
            filter={discoveryUnclusteredFilter}
            minZoomLevel={DISCOVERY_PIN_LABEL_MIN_ZOOM}
            style={{
              textField: ["get", "shortLabel"],
              textSize: 11,
              textOffset: [0, 1.7],
              textAnchor: "top",
              textColor: COLORS.ink,
              textHaloColor: COLORS.surface,
              textHaloWidth: 1.8,
              textAllowOverlap: false,
              textIgnorePlacement: false,
            }}
          />
        </ShapeSource>
      ) : null}

      {gujaratPins.length > 0 ? (
        <ShapeSource
          ref={gujaratSourceRef}
          id="gujarat-pins-source"
          shape={gujaratPinsGeoJSON}
          cluster
          clusterRadius={MAP_CLUSTER_RADIUS}
          clusterMaxZoomLevel={MAP_CLUSTER_MAX_ZOOM}
          onPress={handleGujaratSourcePress}
        >
          <CircleLayer
            id="gujarat-clusters"
            filter={["has", "point_count"]}
            style={{
              circleColor: COLORS.amber,
              circleOpacity: 0.94,
              circleRadius: ["step", ["get", "point_count"], 18, 10, 22, 25, 26, 50, 30],
              circleStrokeWidth: 2.5,
              circleStrokeColor: COLORS.white,
            }}
          />
          <SymbolLayer
            id="gujarat-cluster-count"
            filter={["has", "point_count"]}
            style={{
              textField: ["get", "point_count_abbreviated"],
              textSize: 13,
              textColor: COLORS.white,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
          <CircleLayer
            id="gujarat-unclustered-point"
            filter={gujaratUnclusteredFilter}
            style={{
              circleRadius: 12,
              circleColor: ["get", "pinColor"],
              circleStrokeWidth: 2.5,
              circleStrokeColor: COLORS.white,
            }}
          />
          <SymbolLayer
            id="gujarat-unclustered-initial"
            filter={gujaratUnclusteredFilter}
            style={{
              textField: ["get", "initial"],
              textSize: 11,
              textColor: COLORS.white,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
          <SymbolLayer
            id="gujarat-unclustered-label"
            filter={gujaratUnclusteredFilter}
            minZoomLevel={GUJARAT_PIN_LABEL_MIN_ZOOM}
            style={{
              textField: ["get", "shortLabel"],
              textSize: 11,
              textOffset: [0, 1.7],
              textAnchor: "top",
              textColor: COLORS.ink,
              textHaloColor: COLORS.surface,
              textHaloWidth: 1.8,
              textAllowOverlap: false,
              textIgnorePlacement: false,
            }}
          />
        </ShapeSource>
      ) : null}

      {selectedDiscoveryEntry
        ? (() => {
            const { pin, index } = selectedDiscoveryEntry;
            const visibleAvatars = pin.members.slice(0, 2);
            const extraCount = pin.members.length - visibleAvatars.length;
            const badge = connectionBadgesByHouseholdId?.[pin.householdId] ?? null;
            const badgeVis = badge ? CONNECTION_BADGE_VISUALS[badge] : null;
            return (
              <MarkerView
                key={`selected-discovery-${pin.householdId}`}
                coordinate={[pin.publicLng, pin.publicLat]}
                anchor={{ x: 0.5, y: 0.5 }}
                allowOverlap
              >
                <Pressable
                  accessibilityLabel={`${pin.displayLabel}, ${pin.members.length} linked member${pin.members.length === 1 ? "" : "s"}${badgeVis ? `, ${badgeVis.label}` : ""}`}
                  accessibilityRole="button"
                  style={styles.discoveryPinContainer}
                  onPress={() => handleDiscoveryPinPress(pin.householdId)}
                >
                  <View style={styles.stackedAvatarsRow}>
                    {visibleAvatars.map((member, memberIndex) => {
                      const avatarColor =
                        MAP_PIN_PALETTE[(index + memberIndex) % MAP_PIN_PALETTE.length];
                      return (
                        <MemberAvatar
                          key={member.userId}
                          firstName={member.firstName}
                          avatarUrl={member.avatarUrl}
                          size={34}
                          backgroundColor={avatarColor}
                          style={[
                            styles.discoveryAvatar,
                            badgeVis && { borderColor: badgeVis.ringColor, borderWidth: 2.5 },
                            memberIndex > 0 && styles.discoveryAvatarOverlap,
                            styles.discoveryAvatarSelected,
                          ]}
                          textStyle={styles.discoveryAvatarText}
                        />
                      );
                    })}
                    {extraCount > 0 ? (
                      <View style={styles.discoveryExtraBadge}>
                        <Text style={styles.discoveryExtraText}>+{extraCount}</Text>
                      </View>
                    ) : null}
                    {badgeVis ? (
                      <View style={[styles.connectionPinDot, { backgroundColor: badgeVis.dotBg }]}>
                        <Ionicons name={badgeVis.icon} size={9} color="#FFFFFF" />
                      </View>
                    ) : pin.isVerifiedLocal ? (
                      <View style={styles.verifiedPinDot}>
                        <Ionicons name="checkmark" size={9} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>
                  <View style={[styles.pinLabelPill, styles.pinLabelPillSelected]}>
                    <Text style={[styles.pinLabelText, styles.pinLabelTextSelected]}>
                      {getShortHouseholdLabel(pin.displayLabel)}
                    </Text>
                  </View>
                </Pressable>
              </MarkerView>
            );
          })()
        : null}

      {selectedGujaratEntry
        ? (() => {
            const { pin, index } = selectedGujaratEntry;
            const visibleAvatars = pin.members.slice(0, 2);
            const extraCount = pin.members.length - visibleAvatars.length;
            const badge = connectionBadgesByHouseholdId?.[pin.householdId] ?? null;
            const badgeVis = badge ? CONNECTION_BADGE_VISUALS[badge] : null;
            return (
              <MarkerView
                key={`selected-gujarat-${pin.pinId}`}
                coordinate={[pin.lng, pin.lat]}
                anchor={{ x: 0.5, y: 0.5 }}
                allowOverlap
              >
                <Pressable
                  accessibilityLabel={`${pin.displayLabel} in ${pin.hometownName}${badgeVis ? `, ${badgeVis.label}` : ""}`}
                  accessibilityRole="button"
                  style={styles.discoveryPinContainer}
                  onPress={() => handleDiscoveryPinPress(pin.householdId)}
                >
                  <View style={styles.stackedAvatarsRow}>
                    {visibleAvatars.map((member, memberIndex) => {
                      const avatarColor =
                        MAP_PIN_PALETTE[(index + memberIndex) % MAP_PIN_PALETTE.length];
                      return (
                        <MemberAvatar
                          key={member.userId}
                          firstName={member.firstName}
                          avatarUrl={member.avatarUrl}
                          size={34}
                          backgroundColor={avatarColor}
                          style={[
                            styles.discoveryAvatar,
                            badgeVis && { borderColor: badgeVis.ringColor, borderWidth: 2.5 },
                            memberIndex > 0 && styles.discoveryAvatarOverlap,
                            styles.discoveryAvatarSelected,
                          ]}
                          textStyle={styles.discoveryAvatarText}
                        />
                      );
                    })}
                    {extraCount > 0 ? (
                      <View style={styles.discoveryExtraBadge}>
                        <Text style={styles.discoveryExtraText}>+{extraCount}</Text>
                      </View>
                    ) : null}
                    {badgeVis ? (
                      <View style={[styles.connectionPinDot, { backgroundColor: badgeVis.dotBg }]}>
                        <Ionicons name={badgeVis.icon} size={9} color="#FFFFFF" />
                      </View>
                    ) : pin.isMultiOriginHousehold ? (
                      <View style={styles.multiOriginPinDot}>
                        <Ionicons name="git-branch" size={8} color="#FFFFFF" />
                      </View>
                    ) : pin.isVerifiedLocal ? (
                      <View style={styles.verifiedPinDot}>
                        <Ionicons name="checkmark" size={9} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.pinLabelPill,
                      styles.gujaratPinLabelPill,
                      styles.pinLabelPillSelected,
                    ]}
                  >
                    <Text style={[styles.pinLabelText, styles.pinLabelTextSelected]}>
                      {getShortHouseholdLabel(pin.displayLabel)}
                    </Text>
                  </View>
                </Pressable>
              </MarkerView>
            );
          })()
        : null}

      {mapRegion === "san_antonio"
        ? communityPins.map((pin) => {
            const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
            const isSelected = selectedCommunityPinId === pin.id;
            const showLabel = isSelected || currentZoom >= COMMUNITY_PIN_LABEL_MIN_ZOOM;
            return (
              <MarkerView
                key={`community-pin-${pin.id}`}
                coordinate={[pin.lng, pin.lat]}
                anchor={{ x: 0.5, y: 0.5 }}
                allowOverlap
              >
                <Pressable
                  accessibilityLabel={`${pin.name}, ${meta.label}`}
                  accessibilityRole="button"
                  style={styles.communityPinContainer}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    onPressCommunityPin?.(pin.id);
                  }}
                >
                  <View
                    style={[
                      styles.communityPinBadge,
                      { backgroundColor: meta.color },
                      isSelected && styles.communityPinBadgeSelected,
                    ]}
                  >
                    <Ionicons
                      name={meta.ionicon as ComponentProps<typeof Ionicons>["name"]}
                      size={13}
                      color="#FFFFFF"
                    />
                  </View>
                  {showLabel ? (
                    <View style={[styles.pinLabelPill, isSelected && styles.pinLabelPillSelected]}>
                      <Text
                        numberOfLines={1}
                        style={[styles.pinLabelText, isSelected && styles.pinLabelTextSelected]}
                      >
                        {pin.name.slice(0, 16)}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              </MarkerView>
            );
          })
        : null}
    </MapView>
  );
}

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
  homeRingMarker: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(50, 104, 90, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  homeRingInner: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.secondary,
    borderWidth: 2,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  originAnchorMarker: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(217, 130, 43, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  originAnchorInner: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.amber,
    borderWidth: 2,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  discoveryPinContainer: {
    alignItems: "center",
    gap: 2,
  },
  stackedAvatarsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  discoveryAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  discoveryAvatarOverlap: {
    marginLeft: -10,
  },
  discoveryAvatarSelected: {
    borderColor: COLORS.primary,
  },
  discoveryAvatarText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "700",
  },
  discoveryExtraBadge: {
    marginLeft: -8,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.ink,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  discoveryExtraText: {
    color: COLORS.white,
    fontSize: 9,
    fontWeight: "700",
  },
  connectionPinDot: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
  },
  verifiedPinDot: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: COLORS.secondary,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
  },
  multiOriginPinDot: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: COLORS.amber,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
  },
  pinLabelPill: {
    backgroundColor: COLORS.hudCard,
    borderRadius: RADII.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  gujaratPinLabelPill: {
    borderColor: COLORS.amberBorder,
  },
  pinLabelPillSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  pinLabelText: {
    fontSize: 10,
    fontWeight: "700",
    color: COLORS.ink,
  },
  pinLabelTextSelected: {
    color: COLORS.white,
  },
  fallbackContainer: {
    flex: 1,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  fallbackGrid: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: COLORS.surfaceHigh,
  },
  fallbackCard: {
    maxWidth: 340,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 20,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  fallbackEyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: COLORS.primary,
  },
  fallbackTitle: {
    ...TYPOGRAPHY.cardTitle,
    color: COLORS.ink,
  },
  fallbackBody: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.muted,
  },
  fallbackCoords: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.subtle,
  },
  fallbackRingBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.secondaryBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  fallbackRingText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.secondaryTextDark,
  },
  fallbackPinsRow: {
    gap: 8,
    paddingTop: 6,
  },
  fallbackPinPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  fallbackPinDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    opacity: 0.5,
  },
  fallbackDiscoveryDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  fallbackPinText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
  communityPinContainer: {
    alignItems: "center",
    gap: 2,
  },
  communityPinBadge: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.22,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  communityPinBadgeSelected: {
    borderColor: COLORS.ink,
    borderWidth: 2.5,
    transform: [{ scale: 1.1 }],
  },
});
