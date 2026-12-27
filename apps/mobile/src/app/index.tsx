import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  DEFAULT_DISCOVERY_FILTERS,
  GUJARAT_ALL_ZOOM,
  GUJARAT_DEFAULT_CENTER,
  GUJARAT_DISTRICT_ZOOM,
  GUJARAT_TOWN_ZOOM,
  PRIVACY_RING_DISPLAY_RADIUS_MILES,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  extractOAuthAvatarUrl,
  extractSafeOAuthFirstName,
  filterHouseholdsByConnectionView,
  isSyntheticPreviewHouseholdId,
  parseOriginDeepLinkParam,
  projectGujaratDiscoveryPins,
  type BlurredPreviewResult,
  type ConfirmedNeighborhood,
  type ConnectionMapView,
  type DiscoveryRadiusMiles,
  type GujaratLocation,
  type PersonalizationDraft,
} from "@second-home/shared";
import { useFocusEffect, useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MapCanvas, type MapClusterPressPayload, type MapSyncCamera } from "@/components/MapCanvas";
import { StatusBanner } from "@/components/StatusBanner";
import {
  ClusterHouseholdsCard,
  DiscoveryBottomTray,
  DiscoveryHeaderActions,
  DiscoveryTopControls,
  HomeCorridorTile,
  PinSpotFab,
} from "@/components/discovery/DiscoveryHud";
import { VouchPromptBanner } from "@/components/discovery/VouchPromptBanner";
import { BlurredPreviewCard } from "@/components/onboarding/BlurredPreviewCard";
import { GujaratAutocompleteCard } from "@/components/onboarding/GujaratAutocompleteCard";
import { HouseholdCreatedCard } from "@/components/onboarding/HouseholdCreatedCard";
import { NeighborhoodConfirmCard } from "@/components/onboarding/NeighborhoodConfirmCard";
import { PersonalizeCard } from "@/components/onboarding/PersonalizeCard";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useSanAntonioLocation } from "@/hooks/useSanAntonioLocation";
import { fetchLiveBlurredPreview, sendLiveGpsHeartbeat } from "@/lib/api";
import { captureException } from "@/lib/telemetry";
import { useAppFlow } from "@/state/AppFlowContext";
import { COLORS, RADII } from "@/theme/tokens";

const DISCOVERY_ZOOM_BY_RADIUS: Record<DiscoveryRadiusMiles, number> = {
  2: 12.6,
  5: 11.7,
  10: 11.0,
  25: 9.8,
};

const NEXT_CONNECTION_VIEW: Record<ConnectionMapView, ConnectionMapView> = {
  all: "my_circle",
  my_circle: "new_neighbors",
  new_neighbors: "all",
};

export default function MapHomeScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useLocalSearchParams<{ origin_id?: string | string[] }>();
  const {
    state,
    isHydrated,
    authSession,
    accountStatus,
    myHousehold,
    myProfile,
    liveHouseholds,
    circleMapHouseholds,
    acceptedHouseholdIds,
    householdConnectionBadges,
    incomingPendingRequests,
    eligibleVouchCandidates,
    mapCameraTarget,
    isLoadingDiscovery,
    discoveryError,
    refreshLiveDiscovery,
    refreshLiveConnections,
    vouchMember,
    dismissVouchPrompt,
    communityPins,
    showCommunityPins,
    toggleShowCommunityPins,
    dispatch,
    confirmNeighborhood,
    openAuthForIntent,
    completePersonalization,
    updateFilters,
    toggleMapRegion,
    requestMapFocus,
    toggleGhostMode,
    applyTrustFlags,
    resetPrototypeFlow,
  } = useAppFlow();

  const lastOriginParamRef = useRef<string | null>(null);
  const lastHeartbeatFixRef = useRef<string | null>(null);
  const currentHouseholdIdRef = useRef<string | null>(myHousehold?.householdId ?? null);
  const isMountedRef = useRef(true);
  const wasOfflineRef = useRef(false);
  const { isOffline } = useNetworkStatus();
  const isOfflineRef = useRef(isOffline);
  useEffect(() => {
    isOfflineRef.current = isOffline;
  }, [isOffline]);
  const previewRequestGenRef = useRef(0);
  const [liveBlurredPreview, setLiveBlurredPreview] = useState<{
    key: string;
    result: BlurredPreviewResult;
  } | null>(null);
  const [isLoadingBlurredPreview, setIsLoadingBlurredPreview] = useState(false);
  const [blurredPreviewError, setBlurredPreviewError] = useState<string | null>(null);
  const [justCreatedInviteCode, setJustCreatedInviteCode] = useState<string | null>(null);
  const [isSubmittingPersonalization, setIsSubmittingPersonalization] = useState(false);
  const isSubmittingPersonalizationRef = useRef(false);
  const [personalizeError, setPersonalizeError] = useState<string | null>(null);
  const [isSubmittingVouch, setIsSubmittingVouch] = useState(false);
  const isSubmittingVouchRef = useRef(false);
  const [vouchError, setVouchError] = useState<string | null>(null);
  const [activeCluster, setActiveCluster] = useState<{
    householdIds: string[];
    scopeKey: string;
  } | null>(null);

  const moveCamera = useCallback(
    (center: { lat: number; lng: number }, zoomLevel: number) => {
      requestMapFocus({ center, zoomLevel });
    },
    [requestMapFocus],
  );

  const handleSnappedLocation = useCallback(
    (neighborhood: ConfirmedNeighborhood) => {
      moveCamera(neighborhood.fuzzedCenter, 13.2);
    },
    [moveCamera],
  );

  const handleOutsideSanAntonio = useCallback(() => {
    router.push("/waitlist");
  }, [router]);

  const location = useSanAntonioLocation({
    existingNeighborhood: state.confirmedNeighborhood,
    onSnapped: handleSnappedLocation,
    onOutsideSanAntonio: handleOutsideSanAntonio,
  });

  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    const rawOrigin = Array.isArray(params.origin_id) ? params.origin_id[0] : params.origin_id;
    if (!rawOrigin) {
      lastOriginParamRef.current = null;
      return;
    }
    if (rawOrigin === lastOriginParamRef.current) {
      return;
    }
    const resolved = parseOriginDeepLinkParam(rawOrigin);
    lastOriginParamRef.current = resolved ? rawOrigin : null;
    if (resolved) {
      dispatch({ type: "APPLY_ORIGIN_DEEP_LINK", origin: resolved });
    }
  }, [dispatch, isHydrated, params.origin_id]);

  useFocusEffect(
    useCallback(() => {
      if (state.phase === "discovery" && state.pendingIntent?.type === "open_household") {
        const targetId = state.pendingIntent.householdId;
        dispatch({ type: "CLEAR_PENDING_INTENT" });
        if (!isSyntheticPreviewHouseholdId(targetId)) {
          router.push({ pathname: "/household/[id]", params: { id: targetId } });
        }
      }
    }, [dispatch, router, state.pendingIntent, state.phase]),
  );

  const previewKey =
    state.confirmedNeighborhood && state.selectedOrigin
      ? `${state.confirmedNeighborhood.fuzzedCenter.lat}:${state.confirmedNeighborhood.fuzzedCenter.lng}:${state.selectedOrigin.id}`
      : null;

  const loadBlurredPreview = useCallback(async () => {
    if (
      !state.confirmedNeighborhood ||
      !state.selectedOrigin ||
      !previewKey ||
      state.phase !== "blurred_preview"
    ) {
      return;
    }
    const gen = ++previewRequestGenRef.current;
    const requestKey = previewKey;
    setIsLoadingBlurredPreview(true);
    setBlurredPreviewError(null);
    try {
      const result = await fetchLiveBlurredPreview({
        center: state.confirmedNeighborhood.fuzzedCenter,
        selectedOrigin: state.selectedOrigin,
      });
      if (gen === previewRequestGenRef.current) {
        setLiveBlurredPreview({ key: requestKey, result });
      }
    } catch (err) {
      captureException(err, { scope: "blurred_preview" });
      if (gen === previewRequestGenRef.current) {
        setBlurredPreviewError(
          isOfflineRef.current
            ? "You're offline. Reconnect to load nearby households."
            : err instanceof Error
              ? err.message
              : "Unable to load nearby households.",
        );
      }
    } finally {
      if (gen === previewRequestGenRef.current) {
        setIsLoadingBlurredPreview(false);
      }
    }
  }, [previewKey, state.confirmedNeighborhood, state.phase, state.selectedOrigin]);

  useEffect(() => {
    if (
      !state.confirmedNeighborhood ||
      !state.selectedOrigin ||
      !previewKey ||
      state.phase !== "blurred_preview"
    ) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadBlurredPreview();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    loadBlurredPreview,
    previewKey,
    state.confirmedNeighborhood,
    state.phase,
    state.selectedOrigin,
  ]);

  useEffect(() => {
    const cameBackOnline = wasOfflineRef.current && !isOffline;
    wasOfflineRef.current = isOffline;
    if (!cameBackOnline) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) {
        return;
      }
      if (state.phase === "blurred_preview") {
        return loadBlurredPreview();
      }
      if (state.phase === "discovery") {
        void Promise.allSettled([refreshLiveDiscovery(), refreshLiveConnections()]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOffline, loadBlurredPreview, refreshLiveConnections, refreshLiveDiscovery, state.phase]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentHouseholdIdRef.current = myHousehold?.householdId ?? null;
  }, [myHousehold?.householdId]);

  useEffect(() => {
    if (!state.isAuthenticated || !myHousehold || !location.rawGpsFix) {
      return;
    }
    const key = `${location.rawGpsFix.lat.toFixed(5)}:${location.rawGpsFix.lng.toFixed(5)}`;
    if (lastHeartbeatFixRef.current === key) {
      return;
    }
    lastHeartbeatFixRef.current = key;
    const targetHouseholdId = myHousehold.householdId;
    void sendLiveGpsHeartbeat(location.rawGpsFix)
      .then((result) => {
        if (isMountedRef.current && currentHouseholdIdRef.current === targetHouseholdId) {
          applyTrustFlags(result);
        }
      })
      .catch(() => undefined);
  }, [applyTrustFlags, location.rawGpsFix, myHousehold, state.isAuthenticated]);

  const activeCreatedInviteCode =
    state.isAuthenticated &&
    justCreatedInviteCode &&
    myHousehold?.inviteCode === justCreatedInviteCode
      ? justCreatedInviteCode
      : null;

  const blurredPreview =
    previewKey && liveBlurredPreview?.key === previewKey ? liveBlurredPreview.result : null;

  const discoveryMatches = useMemo(() => {
    if (state.phase !== "discovery" || !state.confirmedNeighborhood) {
      return [];
    }
    const blocked = new Set(state.blockedHouseholdIds);
    return liveHouseholds.filter((h) => !blocked.has(h.householdId));
  }, [liveHouseholds, state.blockedHouseholdIds, state.confirmedNeighborhood, state.phase]);

  const visibleDiscoveryHouseholds = useMemo(
    () =>
      filterHouseholdsByConnectionView({
        connectionView: state.filters.connectionView,
        discoveryHouseholds: discoveryMatches,
        circleHouseholds: circleMapHouseholds,
        acceptedHouseholdIds,
      }),
    [acceptedHouseholdIds, circleMapHouseholds, discoveryMatches, state.filters.connectionView],
  );

  const isGujaratView = state.phase === "discovery" && state.mapRegion === "gujarat";

  const gujaratPins = useMemo(
    () => (isGujaratView ? projectGujaratDiscoveryPins(visibleDiscoveryHouseholds) : []),
    [isGujaratView, visibleDiscoveryHouseholds],
  );

  const clusterScopeKey = `${state.phase}:${state.mapRegion}:${state.filters.connectionView}:${state.filters.originMode}:${state.filters.radiusMiles}:${state.filters.ageBrackets.join(",")}:${state.filters.lifeStages.join(",")}`;

  const clusterHouseholds = useMemo(() => {
    if (
      !activeCluster ||
      activeCluster.scopeKey !== clusterScopeKey ||
      activeCluster.householdIds.length === 0
    ) {
      return [];
    }
    const idSet = new Set(activeCluster.householdIds);
    return visibleDiscoveryHouseholds.filter((h) => idSet.has(h.householdId));
  }, [activeCluster, clusterScopeKey, visibleDiscoveryHouseholds]);

  const syncCamera = useMemo<MapSyncCamera | null>(() => {
    if (!isHydrated || !state.confirmedNeighborhood) {
      return null;
    }
    if (state.phase === "select_hometown") {
      return {
        center: state.confirmedNeighborhood.fuzzedCenter,
        zoomLevel: 12.6,
        key: `select_hometown:${state.confirmedNeighborhood.fuzzedCenter.lat}:${state.confirmedNeighborhood.fuzzedCenter.lng}`,
      };
    }
    if (state.phase === "discovery") {
      const isMyCircle = state.filters.connectionView === "my_circle";
      if (state.mapRegion === "gujarat") {
        if (!isMyCircle && state.filters.originMode === "exact_town" && state.selectedOrigin) {
          const originZoom =
            state.selectedOrigin.type === "district" ? GUJARAT_DISTRICT_ZOOM : GUJARAT_TOWN_ZOOM;
          return {
            center: { lat: state.selectedOrigin.lat, lng: state.selectedOrigin.lng },
            zoomLevel: originZoom,
            key: `discovery:gujarat:${state.selectedOrigin.id}:${originZoom}`,
            region: "gujarat",
          };
        }
        return {
          center: GUJARAT_DEFAULT_CENTER,
          zoomLevel: GUJARAT_ALL_ZOOM,
          key: `discovery:gujarat:${isMyCircle ? "circle" : "all"}:${GUJARAT_ALL_ZOOM}`,
          region: "gujarat",
        };
      }

      const discoveryZoom = isMyCircle
        ? DISCOVERY_ZOOM_BY_RADIUS[25]
        : DISCOVERY_ZOOM_BY_RADIUS[state.filters.radiusMiles];
      return {
        center: state.confirmedNeighborhood.fuzzedCenter,
        zoomLevel: discoveryZoom,
        key: `discovery:sa:${state.filters.connectionView}:${state.filters.radiusMiles}:${state.confirmedNeighborhood.fuzzedCenter.lat}:${state.confirmedNeighborhood.fuzzedCenter.lng}`,
        region: "san_antonio",
      };
    }
    if (state.phase === "blurred_preview" || state.phase === "personalize") {
      const zoom = blurredPreview?.recommendedZoom ?? 11.1;
      return {
        center: state.confirmedNeighborhood.fuzzedCenter,
        zoomLevel: zoom,
        key: `${state.phase}:${state.selectedOrigin?.id ?? "none"}:${zoom}`,
      };
    }
    return {
      center: state.confirmedNeighborhood.fuzzedCenter,
      zoomLevel: 13.2,
      key: `confirm_neighborhood:${state.confirmedNeighborhood.fuzzedCenter.lat}:${state.confirmedNeighborhood.fuzzedCenter.lng}`,
    };
  }, [
    blurredPreview?.recommendedZoom,
    isHydrated,
    state.confirmedNeighborhood,
    state.filters.connectionView,
    state.filters.originMode,
    state.filters.radiusMiles,
    state.mapRegion,
    state.phase,
    state.selectedOrigin,
  ]);

  const handleConfirmNeighborhood = useCallback(
    (neighborhood: ConfirmedNeighborhood) => {
      confirmNeighborhood(neighborhood);
      moveCamera(neighborhood.fuzzedCenter, state.selectedOrigin ? 11.4 : 12.6);
    },
    [confirmNeighborhood, moveCamera, state.selectedOrigin],
  );

  const handleSelectOrigin = useCallback(
    (origin: GujaratLocation) => {
      dispatch({ type: "SELECT_ORIGIN", origin });
      if (state.confirmedNeighborhood) {
        moveCamera(state.confirmedNeighborhood.fuzzedCenter, 11.4);
      }
    },
    [dispatch, moveCamera, state.confirmedNeighborhood],
  );

  const oauthAvatarUrl = extractOAuthAvatarUrl(
    authSession?.user?.user_metadata as Record<string, unknown> | undefined,
  );
  const authFirstName = extractSafeOAuthFirstName(
    authSession?.user?.user_metadata as Record<string, unknown> | undefined,
  );

  const handleCompletePersonalization = useCallback(
    async (
      draft?: PersonalizationDraft,
      whatsappAlertsOptIn?: boolean,
      avatarUrl?: string | null,
    ) => {
      if (isSubmittingPersonalizationRef.current) {
        return;
      }
      isSubmittingPersonalizationRef.current = true;
      setPersonalizeError(null);
      setIsSubmittingPersonalization(true);
      try {
        const result = await completePersonalization(draft, {
          gps: location.rawGpsFix,
          whatsappAlertsOptIn,
          avatarUrl,
        });
        if (result.createdInviteCode) {
          setJustCreatedInviteCode(result.createdInviteCode);
        }
      } catch (err) {
        setPersonalizeError(
          err instanceof Error ? err.message : "Unable to save your household right now.",
        );
      } finally {
        isSubmittingPersonalizationRef.current = false;
        setIsSubmittingPersonalization(false);
      }
    },
    [completePersonalization, location.rawGpsFix],
  );

  const handleEditNeighborhood = useCallback(() => {
    dispatch({ type: "EDIT_NEIGHBORHOOD" });
    const focusCenter =
      location.candidate?.fuzzedCenter ??
      state.confirmedNeighborhood?.fuzzedCenter ??
      SAN_ANTONIO_DEFAULT_CENTER;
    moveCamera(focusCenter, 13.2);
  }, [dispatch, location.candidate, moveCamera, state.confirmedNeighborhood]);

  const handleEditOrigin = useCallback(() => {
    dispatch({ type: "EDIT_ORIGIN" });
    if (state.confirmedNeighborhood) {
      moveCamera(state.confirmedNeighborhood.fuzzedCenter, 12.6);
    }
  }, [dispatch, moveCamera, state.confirmedNeighborhood]);

  const handleReset = useCallback(() => {
    lastOriginParamRef.current = null;
    setJustCreatedInviteCode(null);
    setBlurredPreviewError(null);
    location.resetLocationCapture();
    resetPrototypeFlow();
    moveCamera(SAN_ANTONIO_DEFAULT_CENTER, SAN_ANTONIO_DEFAULT_ZOOM);
  }, [location, moveCamera, resetPrototypeFlow]);

  const privacyRing = useMemo(() => {
    if (isGujaratView) {
      return null;
    }
    if (state.phase === "confirm_neighborhood") {
      return location.candidate
        ? {
            center: location.candidate.fuzzedCenter,
            radiusMiles: PRIVACY_RING_DISPLAY_RADIUS_MILES,
          }
        : null;
    }
    if (
      (state.phase === "select_hometown" ||
        state.phase === "blurred_preview" ||
        (state.phase === "discovery" && !state.isGhostMode)) &&
      state.confirmedNeighborhood
    ) {
      return {
        center: state.confirmedNeighborhood.fuzzedCenter,
        radiusMiles: PRIVACY_RING_DISPLAY_RADIUS_MILES,
      };
    }
    return null;
  }, [
    isGujaratView,
    location.candidate,
    state.confirmedNeighborhood,
    state.isGhostMode,
    state.phase,
  ]);

  const originAnchor = useMemo(
    () =>
      isGujaratView && state.selectedOrigin
        ? {
            center: { lat: state.selectedOrigin.lat, lng: state.selectedOrigin.lng },
            label: state.selectedOrigin.displayName,
          }
        : null,
    [isGujaratView, state.selectedOrigin],
  );

  const activeBlurredPins = useMemo(
    () => (state.phase === "blurred_preview" && blurredPreview ? blurredPreview.households : []),
    [blurredPreview, state.phase],
  );

  const handlePressBlurredPin = useCallback(
    (_householdId: string) => {
      openAuthForIntent({ type: "unlock_map" });
    },
    [openAuthForIntent],
  );

  const selectedHouseholdId = useMemo(
    () => (pathname.startsWith("/household/") ? pathname.slice("/household/".length) : null),
    [pathname],
  );

  const selectedCommunityPinId = useMemo(
    () =>
      pathname.startsWith("/community-pin/") ? pathname.slice("/community-pin/".length) : null,
    [pathname],
  );

  const handlePressDiscoveryPin = useCallback(
    (householdId: string) => {
      setActiveCluster(null);
      const target = { pathname: "/household/[id]" as const, params: { id: householdId } };
      if (pathname === `/household/${householdId}`) {
        return;
      }
      if (pathname.startsWith("/household/")) {
        router.replace(target);
        return;
      }
      router.push(target);
    },
    [pathname, router],
  );

  const handlePressCluster = useCallback(
    (payload: MapClusterPressPayload) => {
      setActiveCluster({ householdIds: payload.householdIds, scopeKey: clusterScopeKey });
    },
    [clusterScopeKey],
  );

  const handlePressCommunityPin = useCallback(
    (pinId: string) => {
      const target = { pathname: "/community-pin/[id]" as const, params: { id: pinId } };
      if (pathname === `/community-pin/${pinId}`) {
        return;
      }
      if (pathname.startsWith("/community-pin/")) {
        router.replace(target);
        return;
      }
      router.push(target);
    },
    [pathname, router],
  );

  return (
    <View style={styles.container}>
      <MapCanvas
        mapRegion={isGujaratView ? "gujarat" : "san_antonio"}
        cameraTarget={mapCameraTarget}
        syncCamera={syncCamera}
        privacyRing={privacyRing}
        originAnchor={originAnchor}
        blurredPins={activeBlurredPins}
        onPressBlurredPin={handlePressBlurredPin}
        discoveryPins={isGujaratView ? [] : visibleDiscoveryHouseholds}
        gujaratPins={gujaratPins}
        connectionBadgesByHouseholdId={householdConnectionBadges}
        selectedHouseholdId={selectedHouseholdId}
        onPressDiscoveryPin={handlePressDiscoveryPin}
        onPressCluster={handlePressCluster}
        communityPins={
          state.phase === "discovery" && !isGujaratView && showCommunityPins ? communityPins : []
        }
        selectedCommunityPinId={selectedCommunityPinId}
        onPressCommunityPin={handlePressCommunityPin}
        interactiveDragAdjust={
          state.phase === "confirm_neighborhood" && location.status === "snapped"
        }
        onMapIdleCenterChange={location.adjustCandidateCenter}
      />

      <SafeAreaView pointerEvents="box-none" style={styles.overlay}>
        <View pointerEvents="box-none" style={styles.topBar}>
          <View pointerEvents="box-none" style={styles.topHeaderRow}>
            <View style={styles.corridorTileWrap}>
              <HomeCorridorTile
                isDiscovery={state.phase === "discovery"}
                isGujaratView={isGujaratView}
                subtitle={
                  isGujaratView
                    ? state.filters.connectionView === "my_circle"
                      ? "Your San Antonio circle in Gujarat"
                      : state.filters.originMode === "exact_town" && state.selectedOrigin
                        ? `Roots: ${state.selectedOrigin.displayName}`
                        : "All Gujarat hometowns"
                    : state.confirmedNeighborhood
                      ? `Near ${state.confirmedNeighborhood.label}`
                      : "Gujarat → San Antonio"
                }
                onFlip={toggleMapRegion}
              />
            </View>

            {state.phase === "discovery" ? (
              <DiscoveryHeaderActions
                incomingRequestsCount={incomingPendingRequests.length}
                readyToVouchCount={eligibleVouchCandidates.length}
                isGhostMode={state.isGhostMode}
                onOpenConnections={() => router.push("/connections")}
                onOpenAccount={() => router.push("/account")}
              />
            ) : null}
          </View>

          {state.phase === "discovery" ? (
            <>
              <DiscoveryTopControls
                filters={state.filters}
                selectedOrigin={state.selectedOrigin}
                mapRegion={state.mapRegion}
                circleHouseholdsCount={circleMapHouseholds.length}
                showCommunityPins={showCommunityPins}
                communityPinsCount={communityPins.length}
                onToggleOriginMode={() =>
                  updateFilters({
                    originMode:
                      state.filters.originMode === "exact_town" ? "all_gujarat" : "exact_town",
                  })
                }
                onCycleConnectionView={() =>
                  updateFilters({
                    connectionView: NEXT_CONNECTION_VIEW[state.filters.connectionView],
                  })
                }
                onOpenFilters={() => router.push("/filters")}
                onToggleCommunityPins={toggleShowCommunityPins}
              />

              {state.isGhostMode ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ghost Mode on. Tap to resume visibility"
                  style={styles.ghostBanner}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    void toggleGhostMode(false).catch(() => undefined);
                  }}
                >
                  <Ionicons name="eye-off" size={13} color={COLORS.amberDark} />
                  <Text style={styles.ghostBannerText}>Ghost Mode on · Tap to resume</Text>
                </Pressable>
              ) : null}

              <StatusBanner
                loading={isLoadingDiscovery}
                loadingLabel="Finding nearby Gujarat neighbors..."
                error={discoveryError}
                onRetry={() => void refreshLiveDiscovery()}
              />
            </>
          ) : null}

          {state.selectedOrigin && state.phase === "confirm_neighborhood" ? (
            <View style={styles.chip}>
              <Text style={styles.chipText}>Pre-selected origin: {state.selectedOrigin.name}</Text>
            </View>
          ) : null}

          {state.pendingInviteCode ? (
            <View style={styles.inviteChip}>
              <Text style={styles.inviteChipText}>
                Household invite ready ({state.pendingInviteCode})
              </Text>
            </View>
          ) : null}
        </View>

        <KeyboardAvoidingView
          behavior="padding"
          pointerEvents="box-none"
          style={styles.bottomStack}
        >
          {isOffline ? (
            <StatusBanner error="You're offline. Some map data and actions require an internet connection." />
          ) : null}

          {state.phase === "confirm_neighborhood" ? (
            <NeighborhoodConfirmCard
              status={location.status}
              candidate={location.candidate}
              offsetMiles={location.offsetMiles}
              errorMessage={location.errorMessage}
              onCaptureGps={() => void location.captureHardwareGps()}
              onConfirm={handleConfirmNeighborhood}
              onRecenter={location.recenterToAnchor}
              onOpenWaitlist={() => router.push("/waitlist")}
              onSimulateGps={location.simulateGpsFix}
            />
          ) : null}

          {state.phase === "select_hometown" ? (
            <GujaratAutocompleteCard
              neighborhoodLabel={state.confirmedNeighborhood?.label ?? "San Antonio"}
              selectedOrigin={state.selectedOrigin}
              onSelectOrigin={handleSelectOrigin}
              onEditNeighborhood={handleEditNeighborhood}
            />
          ) : null}

          {state.phase === "blurred_preview" ? (
            <>
              <StatusBanner
                loading={isLoadingBlurredPreview}
                loadingLabel="Finding nearby Gujarat households..."
                error={blurredPreviewError}
                onRetry={() => void loadBlurredPreview()}
              />
              {blurredPreview && state.selectedOrigin ? (
                <BlurredPreviewCard
                  preview={blurredPreview}
                  selectedOrigin={state.selectedOrigin}
                  neighborhoodLabel={state.confirmedNeighborhood?.label ?? "San Antonio"}
                  onChangeOrigin={handleEditOrigin}
                  onEditNeighborhood={handleEditNeighborhood}
                  onUnlock={() => openAuthForIntent({ type: "unlock_map" })}
                />
              ) : blurredPreviewError && !isLoadingBlurredPreview ? (
                <View style={styles.recoveryCard}>
                  <Pressable
                    style={styles.recoveryPrimaryBtn}
                    onPress={() => openAuthForIntent({ type: "unlock_map" })}
                  >
                    <Text style={styles.recoveryPrimaryBtnText}>Unlock Neighbors</Text>
                  </Pressable>
                  <View style={styles.recoveryRow}>
                    <Pressable style={styles.recoveryChip} onPress={handleEditOrigin}>
                      <Text style={styles.recoveryChipText}>Change Hometown</Text>
                    </Pressable>
                    <Pressable style={styles.recoveryChip} onPress={handleEditNeighborhood}>
                      <Text style={styles.recoveryChipText}>Edit Neighborhood</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </>
          ) : null}

          {state.phase === "personalize" ? (
            <PersonalizeCard
              initialDraft={state.personalization}
              pendingInviteCode={state.pendingInviteCode}
              inviteCode={myHousehold?.inviteCode ?? null}
              firstName={authFirstName}
              oauthAvatarUrl={oauthAvatarUrl}
              isSubmitting={isSubmittingPersonalization}
              submitError={personalizeError}
              onComplete={(draft, whatsappAlertsOptIn, avatarUrl) =>
                void handleCompletePersonalization(draft, whatsappAlertsOptIn, avatarUrl)
              }
            />
          ) : null}

          {state.phase === "discovery" ? (
            <>
              {eligibleVouchCandidates[0] ? (
                <VouchPromptBanner
                  candidate={eligibleVouchCandidates[0]}
                  isSubmitting={isSubmittingVouch}
                  errorMessage={vouchError}
                  onVouch={(userId) => {
                    if (isSubmittingVouchRef.current) {
                      return;
                    }
                    isSubmittingVouchRef.current = true;
                    setIsSubmittingVouch(true);
                    setVouchError(null);
                    void vouchMember(userId)
                      .catch((err) => {
                        setVouchError(
                          err instanceof Error ? err.message : "Unable to vouch right now.",
                        );
                      })
                      .finally(() => {
                        isSubmittingVouchRef.current = false;
                        setIsSubmittingVouch(false);
                      });
                  }}
                  onDismiss={(userId) => {
                    setVouchError(null);
                    dismissVouchPrompt(userId);
                  }}
                  onOpenHousehold={(householdId) => handlePressDiscoveryPin(householdId)}
                />
              ) : null}
              {!isGujaratView && showCommunityPins ? (
                <PinSpotFab onPress={() => router.push("/add-community-pin")} />
              ) : null}
              {activeCreatedInviteCode ? (
                <HouseholdCreatedCard
                  inviteCode={activeCreatedInviteCode}
                  onDone={() => setJustCreatedInviteCode(null)}
                  onAddPhotoAndBio={
                    (accountStatus === "active" || accountStatus === "paused") && Boolean(myProfile)
                      ? () => {
                          setJustCreatedInviteCode(null);
                          router.push("/edit-profile");
                        }
                      : undefined
                  }
                />
              ) : clusterHouseholds.length > 0 ? (
                <ClusterHouseholdsCard
                  households={clusterHouseholds}
                  mapRegion={state.mapRegion}
                  connectionBadgesByHouseholdId={householdConnectionBadges}
                  onSelectHousehold={handlePressDiscoveryPin}
                  onClose={() => setActiveCluster(null)}
                />
              ) : (
                <DiscoveryBottomTray
                  households={visibleDiscoveryHouseholds}
                  neighborhoodLabel={state.confirmedNeighborhood?.label ?? "San Antonio"}
                  mapRegion={state.mapRegion}
                  connectionView={state.filters.connectionView}
                  connectionBadgesByHouseholdId={householdConnectionBadges}
                  isGhostMode={state.isGhostMode}
                  onSelectHousehold={handlePressDiscoveryPin}
                  onShowAllGujarat={() =>
                    updateFilters({ originMode: "all_gujarat", radiusMiles: 25 })
                  }
                  onShowAllNeighbors={() => updateFilters({ connectionView: "all" })}
                  onResetFilters={() => updateFilters(DEFAULT_DISCOVERY_FILTERS)}
                />
              )}
            </>
          ) : null}

          {__DEV__ && (state.phase !== "confirm_neighborhood" || location.status === "snapped") ? (
            <Pressable style={styles.resetPill} onPress={handleReset}>
              <Text style={styles.resetPillText}>Reset prototype flow</Text>
            </Pressable>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.surfaceAlt,
  },
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "space-between",
    padding: 16,
  },
  topBar: {
    gap: 8,
    alignItems: "flex-start",
  },
  topHeaderRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  corridorTileWrap: {
    flex: 1,
  },
  ghostBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.amberTint,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
  },
  ghostBannerText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.amberDark,
  },
  chip: {
    backgroundColor: COLORS.primaryTint,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.primaryTextDark,
  },
  inviteChip: {
    backgroundColor: COLORS.amberTint,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
  },
  inviteChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.amberDark,
  },
  bottomStack: {
    gap: 8,
  },
  recoveryCard: {
    gap: 8,
  },
  recoveryPrimaryBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: RADII.pill,
    alignItems: "center",
  },
  recoveryPrimaryBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: "700",
  },
  recoveryRow: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
  },
  recoveryChip: {
    backgroundColor: COLORS.hudCard,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  recoveryChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.ink,
  },
  resetPill: {
    alignSelf: "center",
    backgroundColor: "rgba(255, 248, 246, 0.9)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resetPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.subtle,
  },
});
