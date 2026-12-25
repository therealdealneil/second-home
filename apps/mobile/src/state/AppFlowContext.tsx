import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  INITIAL_APP_FLOW_STATE,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_DEFAULT_ZOOM,
  appFlowReducer,
  extractSafeOAuthFirstName,
  getEligibleVouchCandidates,
  getHouseholdConnectionBadge,
  getVouchEligibility,
  indexConnectionsByCounterpartUserId,
  isPermittedAccountStatus,
  parsePersistedFlowSnapshot,
  serializeFlowSnapshot,
  toActiveMatchedHouseholdPin,
  type AgeBracket,
  type AppFlowAction,
  type AppFlowState,
  type AppleRevocationStatus,
  type CommunityPin,
  type CommunityPinCategory,
  type CommunityPinReportReason,
  type ConfirmedNeighborhood,
  type ConnectedHouseholdDetail,
  type ConnectionRelationshipType,
  type CreateCommunityPinPayload,
  type DiscoveryFilters,
  type GujaratLocation,
  type HouseholdConnectionBadge,
  type LatLng,
  type LifeStage,
  type LiveConnectionRecord,
  type MapRegion,
  type MatchedHouseholdPin,
  type PendingAuthIntent,
  type PersonalizationDraft,
  type ProfessionField,
  type ProfileUpdateInput,
  type ReportReasonCode,
  type YearsInMetro,
} from "@second-home/shared";
import type { Session } from "@supabase/supabase-js";
import { useRouter } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import type { RawGpsFix } from "@/hooks/useSanAntonioLocation";
import { useForegroundGpsHeartbeat } from "@/hooks/useForegroundGpsHeartbeat";
import {
  blockLiveUser,
  unblockLiveHousehold,
  updateLiveHouseholdLocation,
  updateLiveMyHometown,
  createLiveCommunityPin,
  createLiveHousehold,
  fetchCurrentUserProfileAndHousehold,
  fetchLiveCommunityPins,
  fetchLiveConnectedHouseholds,
  fetchLiveConnections,
  fetchLiveMatchingHouseholds,
  fetchLiveWhatsappHandoffLink,
  fetchMyVouchedUserIds,
  joinLiveHousehold,
  notifyConnectionAccepted,
  reportLiveCommunityPin,
  reportLiveUser,
  respondToLiveConnectionRequest,
  sendLiveConnectionRequest,
  setLiveGhostMode,
  toggleLiveCommunityPinEndorsement,
  updateLiveProfile,
  updateWhatsappAlertsOptIn,
  vouchLiveUser,
  withdrawLiveConnectionRequest,
} from "@/lib/api";
import {
  configureForegroundNotifications,
  flushPendingPushTokenDeletes,
  hasPersistedPushTokenForUser,
  registerForPushNotificationsAsync,
  unregisterPushTokenAsync,
} from "@/lib/notifications";
import {
  deleteCurrentAccount,
  fetchCurrentAccountStatus,
  signOutAuthProviders,
  type ActivationStatus,
} from "@/lib/auth";
import { getSupabaseClient } from "@/lib/supabase";

const STORAGE_KEY = "second_home.app_flow.v1";

type ScopedAccountStatus = {
  userId: string;
  status: ActivationStatus | null;
};

export type MyHouseholdSummary = {
  householdId: string;
  inviteCode: string | null;
  displayLabel: string | null;
  lifeStage: LifeStage | null;
  neighborhoodName: string | null;
  isVerifiedLocal: boolean;
  isHometownVisitVerified: boolean;
  isHouseholdAdmin: boolean;
  whatsappAlertsOptIn: boolean;
};

export type MyProfileSummary = {
  firstName: string;
  avatarUrl: string | null;
  ageBracket: AgeBracket | null;
  interests: string[];
  bio: string | null;
  yearsInMetro: YearsInMetro | null;
  professionField: ProfessionField | null;
  almaMater: string | null;
  isHouseholdAdmin: boolean;
};

type CompletePersonalizationOptions = {
  gps?: RawGpsFix | null;
  whatsappAlertsOptIn?: boolean;
  avatarUrl?: string | null;
};

export type MapFocusRequest = {
  center: LatLng;
  zoomLevel: number;
  region?: MapRegion;
};

export type MapCameraTargetState = {
  center: LatLng;
  zoomLevel: number;
  key: number;
};

type AppFlowContextValue = {
  state: AppFlowState;
  isHydrated: boolean;
  authSession: Session | null;
  accountStatus: ActivationStatus | null;
  myHousehold: MyHouseholdSummary | null;
  myProfile: MyProfileSummary | null;
  liveHouseholds: MatchedHouseholdPin[];
  connectedHouseholds: ConnectedHouseholdDetail[];
  circleMapHouseholds: MatchedHouseholdPin[];
  acceptedHouseholdIds: ReadonlySet<string>;
  householdConnectionBadges: Record<string, HouseholdConnectionBadge>;
  liveConnectionsByUserId: Record<string, LiveConnectionRecord>;
  acceptedConnections: LiveConnectionRecord[];
  incomingPendingRequests: LiveConnectionRecord[];
  outgoingPendingRequests: LiveConnectionRecord[];
  eligibleVouchCandidates: LiveConnectionRecord[];
  mapCameraTarget: MapCameraTargetState;
  vouchClockMs: number;
  isLoadingDiscovery: boolean;
  isLoadingConnections: boolean;
  discoveryError: string | null;
  communityPins: CommunityPin[];
  showCommunityPins: boolean;
  communityPinCategory: CommunityPinCategory | null;
  isLoadingCommunityPins: boolean;
  communityPinsError: string | null;
  dispatch: React.Dispatch<AppFlowAction>;
  confirmNeighborhood: (neighborhood: ConfirmedNeighborhood) => void;
  openAuthForIntent: (intent: PendingAuthIntent) => void;
  completeAuth: (status?: ActivationStatus, userId?: string) => void;
  completePersonalization: (
    draft?: PersonalizationDraft,
    options?: CompletePersonalizationOptions,
  ) => Promise<{ createdInviteCode: string | null }>;
  updateMyProfile: (input: ProfileUpdateInput) => Promise<void>;
  updateFilters: (filters: Partial<DiscoveryFilters>) => void;
  setMapRegion: (region: MapRegion) => void;
  toggleMapRegion: () => void;
  requestMapFocus: (focus: MapFocusRequest) => void;
  toggleGhostMode: (enabled?: boolean) => Promise<void>;
  refreshLiveDiscovery: () => Promise<void>;
  refreshLiveConnections: (options?: { throwOnError?: boolean }) => Promise<void>;
  sendConnectionRequest: (params: {
    userId: string;
    householdId: string;
    icebreakerText?: string | null;
    relationshipType?: ConnectionRelationshipType;
  }) => Promise<void>;
  withdrawConnectionRequest: (params: { connectionId: string; userId: string }) => Promise<void>;
  respondToConnectionRequest: (params: {
    connectionId: string;
    userId: string;
    action: "accept" | "decline";
  }) => Promise<void>;
  getWhatsappHandoffLink: (connectionId: string) => Promise<string>;
  vouchMember: (userId: string) => Promise<void>;
  dismissVouchPrompt: (userId: string) => void;
  blockHousehold: (params: {
    householdId: string;
    memberUserIds: readonly string[];
  }) => Promise<void>;
  unblockHousehold: (householdId: string) => Promise<void>;
  reportMember: (userId: string, reasonCode: ReportReasonCode) => Promise<void>;
  setWhatsappAlertsOptIn: (enabled: boolean) => Promise<void>;
  updateMyHometown: (origin: GujaratLocation) => Promise<void>;
  updateHouseholdLocation: (gps: RawGpsFix) => Promise<{
    neighborhoodName: string;
    isVerifiedLocal: boolean;
  }>;
  applyTrustFlags: (flags: { isVerifiedLocal: boolean; isHometownVisitVerified: boolean }) => void;
  refreshCommunityPins: (categoryOverride?: CommunityPinCategory | null) => Promise<void>;
  toggleShowCommunityPins: () => void;
  setCommunityPinCategory: (category: CommunityPinCategory | null) => void;
  endorseCommunityPin: (pinId: string) => Promise<void>;
  reportCommunityPin: (params: {
    pinId: string;
    reasonCode: CommunityPinReportReason;
    details?: string;
  }) => Promise<void>;
  addCommunityPin: (payload: CreateCommunityPinPayload) => Promise<CommunityPin>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<{ appleRevocation?: AppleRevocationStatus }>;
  resetPrototypeFlow: () => void;
};

const AppFlowContext = createContext<AppFlowContextValue | null>(null);

function resolveUserFirstName(session: Session | null): string {
  return extractSafeOAuthFirstName(
    session?.user?.user_metadata as Record<string, unknown> | undefined,
  );
}

export function AppFlowProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, dispatch] = useReducer(appFlowReducer, INITIAL_APP_FLOW_STATE);
  const [isHydrated, setIsHydrated] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [hasResolvedSession, setHasResolvedSession] = useState(() => getSupabaseClient() === null);
  const [scopedAccountStatus, setScopedAccountStatus] = useState<ScopedAccountStatus | null>(null);

  const [myHousehold, setMyHousehold] = useState<MyHouseholdSummary | null>(null);
  const [myProfile, setMyProfile] = useState<MyProfileSummary | null>(null);
  const [liveHouseholds, setLiveHouseholds] = useState<MatchedHouseholdPin[]>([]);
  const [connectedHouseholds, setConnectedHouseholds] = useState<ConnectedHouseholdDetail[]>([]);
  const [liveConnections, setLiveConnections] = useState<LiveConnectionRecord[]>([]);
  const [mapCameraTarget, setMapCameraTarget] = useState<MapCameraTargetState>({
    center: SAN_ANTONIO_DEFAULT_CENTER,
    zoomLevel: SAN_ANTONIO_DEFAULT_ZOOM,
    key: 0,
  });
  const [dismissedVouchUserIds, setDismissedVouchUserIds] = useState<string[]>([]);
  const [vouchClockMs, setVouchClockMs] = useState(() => Date.now());
  const [pendingVouchSyncTick, setPendingVouchSyncTick] = useState(0);
  const [isLoadingDiscovery, setIsLoadingDiscovery] = useState(false);
  const [isLoadingConnections, setIsLoadingConnections] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [communityPins, setCommunityPins] = useState<CommunityPin[]>([]);
  const [showCommunityPins, setShowCommunityPins] = useState(true);
  const [communityPinCategory, setCommunityPinCategory] = useState<CommunityPinCategory | null>(
    null,
  );
  const [isLoadingCommunityPins, setIsLoadingCommunityPins] = useState(false);
  const [communityPinsError, setCommunityPinsError] = useState<string | null>(null);

  const userMutatedBeforeHydrationRef = useRef(false);
  const authSyncGenerationRef = useRef(0);
  const currentUserIdRef = useRef<string | null>(null);
  const accountLifetimeIdRef = useRef(0);
  const discoveryRequestGenRef = useRef(0);
  const profileRequestGenRef = useRef(0);
  const connectionsRequestGenRef = useRef(0);
  const connectionsLoadingGenRef = useRef(0);
  const blockedMembersByHouseholdRef = useRef<Map<string, readonly string[]>>(new Map());
  const locationMutationGenRef = useRef(0);
  const connectedHouseholdsGenRef = useRef(0);
  const vouchMutationGenRef = useRef(0);
  const pendingVouchSyncRef = useRef<{ userId: string; userIds: string[] } | null>(null);
  const communityPinsGenRef = useRef(0);
  const myHouseholdRef = useRef<MyHouseholdSummary | null>(null);
  const confirmedCenterRef = useRef<LatLng | null>(
    state.confirmedNeighborhood?.fuzzedCenter ?? null,
  );
  const selectedOriginDistrictRef = useRef<string | null>(state.selectedOrigin?.district ?? null);

  useEffect(() => {
    myHouseholdRef.current = myHousehold;
  }, [myHousehold]);

  useEffect(() => {
    confirmedCenterRef.current = state.confirmedNeighborhood?.fuzzedCenter ?? null;
  }, [state.confirmedNeighborhood?.fuzzedCenter]);

  useEffect(() => {
    selectedOriginDistrictRef.current = state.selectedOrigin?.district ?? null;
  }, [state.selectedOrigin?.district]);

  const accountStatus: ActivationStatus | null =
    authSession?.user && scopedAccountStatus?.userId === authSession.user.id
      ? scopedAccountStatus.status
      : null;

  const loadMyProfileAndConnections = useCallback(async (userId: string) => {
    const startingVouchGen = vouchMutationGenRef.current;
    const startingLocationGen = locationMutationGenRef.current;
    const startingLifetime = accountLifetimeIdRef.current;
    const profileGen = ++profileRequestGenRef.current;
    const connGen = ++connectionsRequestGenRef.current;
    const loadingGen = ++connectionsLoadingGenRef.current;
    const hhGen = ++connectedHouseholdsGenRef.current;
    setIsLoadingConnections(true);
    try {
      const [profileResult, connResult, connectedHhResult, vouchesResult] =
        await Promise.allSettled([
          fetchCurrentUserProfileAndHousehold(userId),
          fetchLiveConnections(),
          fetchLiveConnectedHouseholds({
            center: confirmedCenterRef.current,
            selectedOriginDistrict: selectedOriginDistrictRef.current,
          }),
          fetchMyVouchedUserIds(userId),
        ]);

      if (
        currentUserIdRef.current !== userId ||
        accountLifetimeIdRef.current !== startingLifetime
      ) {
        return;
      }

      if (
        profileGen === profileRequestGenRef.current &&
        startingLocationGen === locationMutationGenRef.current
      ) {
        if (profileResult.status === "fulfilled" && profileResult.value) {
          const { profile, household, inviteCode } = profileResult.value;
          setMyHousehold({
            householdId: household.id,
            inviteCode,
            displayLabel: household.display_label,
            lifeStage: household.life_stage,
            neighborhoodName: household.neighborhood_name,
            isVerifiedLocal: household.is_verified_local,
            isHometownVisitVerified: profile.is_hometown_visit_verified,
            isHouseholdAdmin: profile.is_household_admin,
            whatsappAlertsOptIn: profile.whatsapp_alerts_opt_in,
          });
          setMyProfile({
            firstName: profile.first_name,
            avatarUrl: profile.avatar_url ?? null,
            ageBracket: profile.age_bracket,
            interests: profile.interests,
            bio: profile.bio ?? null,
            yearsInMetro: profile.years_in_metro ?? null,
            professionField: profile.profession_field ?? null,
            almaMater: profile.alma_mater ?? null,
            isHouseholdAdmin: profile.is_household_admin,
          });
          dispatch({
            type: "TOGGLE_GHOST_MODE",
            enabled: profile.status === "paused",
          });
        } else if (profileResult.status === "fulfilled") {
          setMyHousehold(null);
          setMyProfile(null);
        }
      }

      if (connResult.status === "fulfilled" && connGen === connectionsRequestGenRef.current) {
        setLiveConnections(connResult.value);
      }

      if (connectedHhResult.status === "fulfilled" && hhGen === connectedHouseholdsGenRef.current) {
        setConnectedHouseholds(connectedHhResult.value);
      }

      if (
        vouchesResult.status === "fulfilled" &&
        vouchMutationGenRef.current === startingVouchGen
      ) {
        pendingVouchSyncRef.current = { userId, userIds: vouchesResult.value };
        setPendingVouchSyncTick((t) => t + 1);
      }
    } finally {
      if (loadingGen === connectionsLoadingGenRef.current) {
        setIsLoadingConnections(false);
      }
    }
  }, []);

  useEffect(() => {
    const pending = pendingVouchSyncRef.current;
    if (!isHydrated || !state.isAuthenticated || !pending) {
      return;
    }
    if (authSession?.user?.id !== pending.userId) {
      return;
    }
    pendingVouchSyncRef.current = null;
    dispatch({ type: "SYNC_VOUCHED_USERS", userIds: pending.userIds });
  }, [authSession?.user?.id, isHydrated, pendingVouchSyncTick, state.isAuthenticated]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return;
    }

    let cancelled = false;

    async function syncSession(session: Session | null) {
      const generation = ++authSyncGenerationRef.current;
      if (cancelled) {
        return;
      }
      setAuthSession(session);
      setHasResolvedSession(true);
      const nextUserId = session?.user?.id ?? null;
      if (currentUserIdRef.current !== nextUserId) {
        accountLifetimeIdRef.current += 1;
      }
      currentUserIdRef.current = nextUserId;
      if (!session?.user) {
        discoveryRequestGenRef.current += 1;
        connectionsRequestGenRef.current += 1;
        connectedHouseholdsGenRef.current += 1;
        setIsLoadingDiscovery(false);
        setIsLoadingConnections(false);
        setDiscoveryError(null);
        setScopedAccountStatus(null);
        setMyHousehold(null);
        setMyProfile(null);
        setLiveHouseholds([]);
        setConnectedHouseholds([]);
        setLiveConnections([]);
        setMapCameraTarget((prev) => ({
          center: SAN_ANTONIO_DEFAULT_CENTER,
          zoomLevel: SAN_ANTONIO_DEFAULT_ZOOM,
          key: prev.key > 0 ? prev.key + 1 : 0,
        }));
        return;
      }
      const sessionUserId = session.user.id;
      setScopedAccountStatus((prev) => (prev?.userId === sessionUserId ? prev : null));
      const nextStatus = await fetchCurrentAccountStatus(sessionUserId);
      if (!cancelled && generation === authSyncGenerationRef.current) {
        setScopedAccountStatus({ userId: sessionUserId, status: nextStatus });
        if (nextStatus === "active" || nextStatus === "paused") {
          void loadMyProfileAndConnections(sessionUserId);
          configureForegroundNotifications();
          void flushPendingPushTokenDeletes(sessionUserId)
            .catch(() => undefined)
            .then(async () => {
              if (cancelled || generation !== authSyncGenerationRef.current) {
                return;
              }
              const hasToken = await hasPersistedPushTokenForUser(sessionUserId);
              if (!hasToken && !cancelled && generation === authSyncGenerationRef.current) {
                void registerForPushNotificationsAsync(sessionUserId, {
                  promptIfUndetermined: true,
                });
              }
            });
        }
      }
    }

    void supabase.auth.getSession().then(({ data }) => syncSession(data.session));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void syncSession(session);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [loadMyProfileAndConnections]);

  useEffect(() => {
    if (!isHydrated || !hasResolvedSession || !getSupabaseClient()) {
      return;
    }
    if (!authSession?.user) {
      dispatch({ type: "RECONCILE_AUTH_SESSION", isAuthenticated: false });
      return;
    }
    const currentUserStatus =
      scopedAccountStatus?.userId === authSession.user.id ? scopedAccountStatus.status : null;
    const isConfirmedAndPermitted =
      Boolean(authSession.user.phone_confirmed_at) && isPermittedAccountStatus(currentUserStatus);
    dispatch({ type: "RECONCILE_AUTH_SESSION", isAuthenticated: isConfirmedAndPermitted });
  }, [authSession, hasResolvedSession, isHydrated, scopedAccountStatus]);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (cancelled) {
          return;
        }
        if (userMutatedBeforeHydrationRef.current) {
          setCanPersist(true);
          return;
        }
        if (raw) {
          const restored = parsePersistedFlowSnapshot(raw);
          if (restored) {
            dispatch({ type: "HYDRATE_STATE", payload: restored });
          } else {
            await AsyncStorage.removeItem(STORAGE_KEY);
          }
        }
        setCanPersist(true);
      } catch {
        // Non-blocking hydration
      } finally {
        if (!cancelled) {
          setIsHydrated(true);
        }
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const trackedDispatch = useCallback<React.Dispatch<AppFlowAction>>(
    (action) => {
      if (
        !isHydrated &&
        action.type !== "HYDRATE_STATE" &&
        action.type !== "APPLY_ORIGIN_DEEP_LINK" &&
        action.type !== "SET_PENDING_INVITE_CODE" &&
        action.type !== "SET_PENDING_INTENT"
      ) {
        userMutatedBeforeHydrationRef.current = true;
      }
      dispatch(action);
    },
    [isHydrated],
  );

  useEffect(() => {
    if (!isHydrated || !canPersist) {
      return;
    }
    void AsyncStorage.setItem(STORAGE_KEY, serializeFlowSnapshot(state)).catch(() => {
      // Ignore persistence failures
    });
  }, [canPersist, isHydrated, state]);

  const refreshLiveConnections = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      const userId = authSession?.user?.id;
      const startingLifetime = accountLifetimeIdRef.current;
      if (!userId || !getSupabaseClient() || currentUserIdRef.current !== userId) {
        return;
      }
      const connGen = ++connectionsRequestGenRef.current;
      const hhGen = ++connectedHouseholdsGenRef.current;
      const [connResult, connectedHhResult] = await Promise.allSettled([
        fetchLiveConnections(),
        fetchLiveConnectedHouseholds({
          center: confirmedCenterRef.current,
          selectedOriginDistrict: selectedOriginDistrictRef.current,
        }),
      ]);
      if (
        currentUserIdRef.current !== userId ||
        accountLifetimeIdRef.current !== startingLifetime
      ) {
        return;
      }
      if (connResult.status === "fulfilled" && connGen === connectionsRequestGenRef.current) {
        setLiveConnections(connResult.value);
      }
      if (connectedHhResult.status === "fulfilled" && hhGen === connectedHouseholdsGenRef.current) {
        setConnectedHouseholds(connectedHhResult.value);
      }
      if (options?.throwOnError) {
        if (connResult.status === "rejected") {
          throw connResult.reason instanceof Error
            ? connResult.reason
            : new Error("Unable to refresh connections.");
        }
        if (connectedHhResult.status === "rejected") {
          throw connectedHhResult.reason instanceof Error
            ? connectedHhResult.reason
            : new Error("Unable to refresh connected households.");
        }
      }
    },
    [authSession?.user?.id],
  );

  useEffect(() => {
    const userId = authSession?.user?.id;
    if (
      !userId ||
      !state.isAuthenticated ||
      !getSupabaseClient() ||
      (accountStatus !== "active" && accountStatus !== "paused")
    ) {
      return;
    }
    let cancelled = false;
    const startingLifetime = accountLifetimeIdRef.current;
    const hhGen = ++connectedHouseholdsGenRef.current;
    void fetchLiveConnectedHouseholds({
      center: state.confirmedNeighborhood?.fuzzedCenter ?? null,
      selectedOriginDistrict: state.selectedOrigin?.district ?? null,
    })
      .then((rows) => {
        if (
          !cancelled &&
          currentUserIdRef.current === userId &&
          accountLifetimeIdRef.current === startingLifetime &&
          hhGen === connectedHouseholdsGenRef.current
        ) {
          setConnectedHouseholds(rows);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    accountStatus,
    authSession?.user?.id,
    state.confirmedNeighborhood?.fuzzedCenter,
    state.isAuthenticated,
    state.selectedOrigin?.district,
  ]);

  const { originMode, radiusMiles, ageBrackets, lifeStages } = state.filters;

  const refreshLiveDiscovery = useCallback(async () => {
    if (
      state.phase !== "discovery" ||
      !state.isAuthenticated ||
      !state.confirmedNeighborhood ||
      !getSupabaseClient()
    ) {
      return;
    }
    const gen = ++discoveryRequestGenRef.current;
    await Promise.resolve();
    if (gen !== discoveryRequestGenRef.current) {
      return;
    }
    setIsLoadingDiscovery(true);
    setDiscoveryError(null);
    try {
      const households = await fetchLiveMatchingHouseholds({
        center: state.confirmedNeighborhood.fuzzedCenter,
        selectedOrigin: state.selectedOrigin,
        filters: { originMode, radiusMiles, ageBrackets, lifeStages, connectionView: "all" },
      });
      if (gen === discoveryRequestGenRef.current) {
        setLiveHouseholds(households);
      }
    } catch (err) {
      if (gen === discoveryRequestGenRef.current) {
        setDiscoveryError(
          err instanceof Error ? err.message : "Unable to load matching households.",
        );
      }
    } finally {
      if (gen === discoveryRequestGenRef.current) {
        setIsLoadingDiscovery(false);
      }
    }
  }, [
    ageBrackets,
    lifeStages,
    originMode,
    radiusMiles,
    state.confirmedNeighborhood,
    state.isAuthenticated,
    state.phase,
    state.selectedOrigin,
  ]);

  useEffect(() => {
    if (state.phase !== "discovery" || !state.isAuthenticated) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return refreshLiveDiscovery();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshLiveDiscovery, state.isAuthenticated, state.phase]);

  const refreshCommunityPins = useCallback(
    async (categoryOverride?: CommunityPinCategory | null) => {
      if (state.phase !== "discovery" || !state.isAuthenticated || !getSupabaseClient()) {
        return;
      }
      const gen = ++communityPinsGenRef.current;
      const activeCategory =
        categoryOverride !== undefined ? categoryOverride : communityPinCategory;
      setIsLoadingCommunityPins(true);
      setCommunityPinsError(null);
      try {
        const pins = await fetchLiveCommunityPins({
          category: activeCategory,
          center: state.confirmedNeighborhood?.fuzzedCenter ?? null,
          radiusMeters: state.filters.radiusMiles * 1609.344,
        });
        if (gen === communityPinsGenRef.current) {
          setCommunityPins(pins);
        }
      } catch (err) {
        if (gen === communityPinsGenRef.current) {
          setCommunityPinsError(
            err instanceof Error ? err.message : "Unable to load community spots.",
          );
        }
      } finally {
        if (gen === communityPinsGenRef.current) {
          setIsLoadingCommunityPins(false);
        }
      }
    },
    [
      communityPinCategory,
      state.confirmedNeighborhood,
      state.filters.radiusMiles,
      state.isAuthenticated,
      state.phase,
    ],
  );

  useEffect(() => {
    if (state.phase !== "discovery" || !state.isAuthenticated || !showCommunityPins) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return refreshCommunityPins();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshCommunityPins, showCommunityPins, state.isAuthenticated, state.phase]);

  const toggleShowCommunityPins = useCallback(() => {
    setShowCommunityPins((prev) => !prev);
  }, []);

  const endorseCommunityPin = useCallback(async (pinId: string) => {
    const result = await toggleLiveCommunityPinEndorsement(pinId);
    setCommunityPins((prev) =>
      prev.map((pin) =>
        pin.id === pinId
          ? {
              ...pin,
              viewerHasEndorsed: result.endorsed,
              endorsementCount: result.endorsement_count,
            }
          : pin,
      ),
    );
  }, []);

  const reportCommunityPin = useCallback(
    async (params: { pinId: string; reasonCode: CommunityPinReportReason; details?: string }) => {
      await reportLiveCommunityPin(params);
    },
    [],
  );

  const addCommunityPin = useCallback(
    async (payload: CreateCommunityPinPayload): Promise<CommunityPin> => {
      const created = await createLiveCommunityPin(payload);
      const enriched: CommunityPin = {
        ...created,
        createdByVerifiedLocal: myHousehold?.isVerifiedLocal ?? false,
      };
      setCommunityPins((prev) => [enriched, ...prev.filter((pin) => pin.id !== enriched.id)]);
      setShowCommunityPins(true);
      void refreshCommunityPins();
      return enriched;
    },
    [myHousehold?.isVerifiedLocal, refreshCommunityPins],
  );

  const confirmNeighborhood = useCallback(
    (neighborhood: ConfirmedNeighborhood) => {
      trackedDispatch({ type: "CONFIRM_NEIGHBORHOOD", neighborhood });
    },
    [trackedDispatch],
  );

  const openAuthForIntent = useCallback(
    (intent: PendingAuthIntent) => {
      trackedDispatch({ type: "SET_PENDING_INTENT", intent });
      router.push("/auth");
    },
    [router, trackedDispatch],
  );

  const completeAuth = useCallback(
    (status?: ActivationStatus, userId?: string) => {
      if (userId && userId !== currentUserIdRef.current) {
        return;
      }
      if (status) {
        authSyncGenerationRef.current += 1;
        const resolvedUserId = userId ?? currentUserIdRef.current;
        if (resolvedUserId) {
          currentUserIdRef.current = resolvedUserId;
          setScopedAccountStatus({ userId: resolvedUserId, status });
          if (status === "active" || status === "paused") {
            void loadMyProfileAndConnections(resolvedUserId);
          }
        }
      }
      trackedDispatch({ type: "COMPLETE_AUTH" });
    },
    [loadMyProfileAndConnections, trackedDispatch],
  );

  const completePersonalization = useCallback(
    async (
      draft?: PersonalizationDraft,
      options?: CompletePersonalizationOptions,
    ): Promise<{ createdInviteCode: string | null }> => {
      const effectiveDraft = draft ?? state.personalization;
      const supabase = getSupabaseClient();
      const userId = authSession?.user?.id;
      let createdInviteCode: string | null = null;

      if (supabase && userId && accountStatus === "pending_household") {
        if (!state.selectedOrigin) {
          throw new Error("Select your Gujarat hometown before continuing.");
        }
        const gpsSource = options?.gps ?? null;
        if (!gpsSource) {
          throw new Error("Confirm your San Antonio neighborhood GPS before continuing.");
        }

        const firstName = resolveUserFirstName(authSession);
        const avatarUrl = options?.avatarUrl ?? null;

        if (state.pendingInviteCode) {
          const joined = await joinLiveHousehold({
            gps: gpsSource,
            inviteCode: state.pendingInviteCode,
            hometownLocationId: state.selectedOrigin.id,
            firstName,
            avatarUrl,
            ageBracket: effectiveDraft.ageBracket,
            interests: effectiveDraft.interests,
            whatsappAlertsOptIn: options?.whatsappAlertsOptIn ?? false,
          });
          authSyncGenerationRef.current += 1;
          if (currentUserIdRef.current !== userId) {
            return { createdInviteCode: null };
          }
          setMyHousehold({
            householdId: joined.householdId,
            inviteCode: null,
            displayLabel: joined.displayLabel,
            lifeStage: joined.lifeStage,
            neighborhoodName: joined.neighborhoodName,
            isVerifiedLocal: joined.isVerifiedLocal,
            isHometownVisitVerified: false,
            isHouseholdAdmin: false,
            whatsappAlertsOptIn: options?.whatsappAlertsOptIn ?? false,
          });
          setMyProfile({
            firstName,
            avatarUrl,
            ageBracket: effectiveDraft.ageBracket,
            interests: [...effectiveDraft.interests],
            bio: null,
            yearsInMetro: null,
            professionField: null,
            almaMater: null,
            isHouseholdAdmin: false,
          });
          setScopedAccountStatus({ userId, status: joined.status });
          if (joined.status === "active") {
            configureForegroundNotifications();
            void registerForPushNotificationsAsync(userId, { promptIfUndetermined: true });
          }
        } else {
          const created = await createLiveHousehold({
            gps: gpsSource,
            hometownLocationId: state.selectedOrigin.id,
            firstName,
            avatarUrl,
            ageBracket: effectiveDraft.ageBracket,
            lifeStage: effectiveDraft.lifeStage,
            interests: effectiveDraft.interests,
            whatsappAlertsOptIn: options?.whatsappAlertsOptIn ?? false,
          });
          authSyncGenerationRef.current += 1;
          if (currentUserIdRef.current !== userId) {
            return { createdInviteCode: null };
          }
          createdInviteCode = created.inviteCode;
          setMyHousehold({
            householdId: created.householdId,
            inviteCode: created.inviteCode,
            displayLabel: created.displayLabel,
            lifeStage: created.lifeStage,
            neighborhoodName: created.neighborhoodName,
            isVerifiedLocal: created.isVerifiedLocal,
            isHometownVisitVerified: false,
            isHouseholdAdmin: true,
            whatsappAlertsOptIn: options?.whatsappAlertsOptIn ?? false,
          });
          setMyProfile({
            firstName,
            avatarUrl,
            ageBracket: effectiveDraft.ageBracket,
            interests: [...effectiveDraft.interests],
            bio: null,
            yearsInMetro: null,
            professionField: null,
            almaMater: null,
            isHouseholdAdmin: true,
          });
          setScopedAccountStatus({ userId, status: created.status });
          if (created.status === "active") {
            configureForegroundNotifications();
            void registerForPushNotificationsAsync(userId, { promptIfUndetermined: true });
          }
        }
      }

      trackedDispatch({ type: "COMPLETE_PERSONALIZATION", personalization: draft });
      return { createdInviteCode };
    },
    [
      accountStatus,
      authSession,
      state.pendingInviteCode,
      state.personalization,
      state.selectedOrigin,
      trackedDispatch,
    ],
  );

  const updateMyProfile = useCallback(
    async (input: ProfileUpdateInput) => {
      const userId = authSession?.user?.id;
      const startingLifetime = accountLifetimeIdRef.current;
      if (!userId || !getSupabaseClient()) {
        throw new Error("Sign in to update your profile.");
      }
      const updated = await updateLiveProfile(input);
      if (
        currentUserIdRef.current !== userId ||
        accountLifetimeIdRef.current !== startingLifetime
      ) {
        return;
      }
      // Invalidate any in-flight profile loads so an older snapshot cannot overwrite this save.
      profileRequestGenRef.current += 1;
      setMyProfile({
        firstName: updated.first_name,
        avatarUrl: updated.avatar_url,
        ageBracket: updated.age_bracket,
        interests: updated.interests,
        bio: updated.bio,
        yearsInMetro: updated.years_in_metro,
        professionField: updated.profession_field,
        almaMater: updated.alma_mater,
        isHouseholdAdmin: updated.is_household_admin,
      });
      setMyHousehold((prev) =>
        prev
          ? {
              ...prev,
              displayLabel: updated.display_label,
              lifeStage: updated.life_stage,
            }
          : prev,
      );
      if (!myHouseholdRef.current) {
        // Reconcile household initialization if the user saved before the initial load finished.
        void loadMyProfileAndConnections(userId);
      } else {
        void refreshLiveConnections();
      }
      void refreshLiveDiscovery();
    },
    [
      authSession?.user?.id,
      loadMyProfileAndConnections,
      refreshLiveConnections,
      refreshLiveDiscovery,
    ],
  );

  const updateFilters = useCallback(
    (filters: Partial<DiscoveryFilters>) => {
      trackedDispatch({ type: "UPDATE_FILTERS", filters });
    },
    [trackedDispatch],
  );

  const setMapRegion = useCallback(
    (region: MapRegion) => {
      trackedDispatch({ type: "SET_MAP_REGION", region });
    },
    [trackedDispatch],
  );

  const toggleMapRegion = useCallback(() => {
    trackedDispatch({ type: "TOGGLE_MAP_REGION" });
  }, [trackedDispatch]);

  const requestMapFocus = useCallback(
    (focus: MapFocusRequest) => {
      if (focus.region) {
        trackedDispatch({ type: "SET_MAP_REGION", region: focus.region });
      }
      setMapCameraTarget((prev) => ({
        center: focus.center,
        zoomLevel: focus.zoomLevel,
        key: prev.key + 1,
      }));
    },
    [trackedDispatch],
  );

  const toggleGhostMode = useCallback(
    async (enabled?: boolean) => {
      const nextPaused = enabled ?? !state.isGhostMode;
      if (getSupabaseClient() && authSession?.user?.id) {
        await setLiveGhostMode(nextPaused);
      }
      trackedDispatch({ type: "TOGGLE_GHOST_MODE", enabled: nextPaused });
    },
    [authSession?.user?.id, state.isGhostMode, trackedDispatch],
  );

  const sendConnectionRequest = useCallback(
    async (params: {
      userId: string;
      householdId: string;
      icebreakerText?: string | null;
      relationshipType?: ConnectionRelationshipType;
    }) => {
      const startingUserId = authSession?.user?.id ?? null;
      const startingAccountLifetime = accountLifetimeIdRef.current;
      let timestamp = new Date().toISOString();
      const relationshipType = params.relationshipType ?? "neighbor_intro";
      const trimmedNote = params.icebreakerText?.trim() ?? "";
      if (getSupabaseClient() && startingUserId) {
        const created = await sendLiveConnectionRequest({
          recipientId: params.userId,
          icebreakerText: params.icebreakerText ?? null,
          relationshipType,
        });
        if (
          currentUserIdRef.current !== startingUserId ||
          accountLifetimeIdRef.current !== startingAccountLifetime
        ) {
          return;
        }
        timestamp = created.createdAt;
        const household =
          liveHouseholds.find((h) => h.householdId === params.householdId) ??
          connectedHouseholds.find((h) => h.householdId === params.householdId);
        const member = household?.members.find((m) => m.userId === params.userId);
        const optimisticRecord: LiveConnectionRecord = {
          connectionId: created.connectionId,
          direction: "outgoing",
          counterpartUserId: params.userId,
          counterpartFirstName: member?.firstName ?? "Neighbor",
          counterpartHometownName: member?.hometownName ?? "Gujarat",
          counterpartHometownDistrict: member?.hometownDistrict ?? "Gujarat",
          counterpartHouseholdId: params.householdId,
          status: "pending",
          relationshipType: created.relationshipType,
          icebreakerText: trimmedNote,
          createdAt: created.createdAt,
          respondedAt: null,
          counterpartAvatarUrl: member?.avatarUrl ?? null,
          counterpartAgeBracket: member?.ageBracket ?? null,
          counterpartVouchCount: member?.vouchCount ?? 0,
          counterpartIsHometownVisitVerified: member?.isHometownVisitVerified ?? false,
          counterpartIsPaused: false,
          counterpartHouseholdLabel: household?.displayLabel ?? null,
          counterpartLifeStage: household?.lifeStage ?? null,
          counterpartNeighborhoodName: household?.neighborhoodName ?? null,
          counterpartIsVerifiedLocal: household?.isVerifiedLocal ?? false,
          counterpartPublicLat: household?.publicLat ?? null,
          counterpartPublicLng: household?.publicLng ?? null,
          counterpartHometownLat: member?.hometownLat ?? null,
          counterpartHometownLng: member?.hometownLng ?? null,
          counterpartInterests: member?.interests ? [...member.interests] : [],
          counterpartBio: member?.bio ?? null,
          counterpartYearsInMetro: member?.yearsInMetro ?? null,
          counterpartProfessionField: member?.professionField ?? null,
          counterpartAlmaMater: member?.almaMater ?? null,
        };
        connectionsRequestGenRef.current += 1;
        setLiveConnections((prev) => [
          optimisticRecord,
          ...prev.filter((conn) => conn.connectionId !== created.connectionId),
        ]);
      }
      if (
        currentUserIdRef.current !== startingUserId ||
        accountLifetimeIdRef.current !== startingAccountLifetime
      ) {
        return;
      }
      trackedDispatch({
        type: "SEND_CONNECTION_REQUEST",
        userId: params.userId,
        householdId: params.householdId,
        icebreakerText: params.icebreakerText ?? null,
        relationshipType,
        timestamp,
      });
      await refreshLiveConnections().catch(() => undefined);
    },
    [
      authSession?.user?.id,
      connectedHouseholds,
      liveHouseholds,
      refreshLiveConnections,
      trackedDispatch,
    ],
  );

  const withdrawConnectionRequest = useCallback(
    async (params: { connectionId: string; userId: string }) => {
      const startingUserId = authSession?.user?.id ?? null;
      const startingAccountLifetime = accountLifetimeIdRef.current;
      if (getSupabaseClient() && startingUserId) {
        await withdrawLiveConnectionRequest(params.connectionId);
        if (
          currentUserIdRef.current !== startingUserId ||
          accountLifetimeIdRef.current !== startingAccountLifetime
        ) {
          return;
        }
      }
      connectionsRequestGenRef.current += 1;
      setLiveConnections((prev) =>
        prev.filter((conn) => conn.connectionId !== params.connectionId),
      );
      trackedDispatch({
        type: "WITHDRAW_CONNECTION_REQUEST",
        userId: params.userId,
      });
      await refreshLiveConnections().catch(() => undefined);
    },
    [authSession?.user?.id, refreshLiveConnections, trackedDispatch],
  );

  const respondToConnectionRequest = useCallback(
    async (params: { connectionId: string; userId: string; action: "accept" | "decline" }) => {
      const startingUserId = authSession?.user?.id ?? null;
      const startingAccountLifetime = accountLifetimeIdRef.current;
      if (getSupabaseClient() && startingUserId) {
        const updated = await respondToLiveConnectionRequest({
          connectionId: params.connectionId,
          action: params.action,
        });
        if (
          currentUserIdRef.current !== startingUserId ||
          accountLifetimeIdRef.current !== startingAccountLifetime
        ) {
          return;
        }
        connectionsRequestGenRef.current += 1;
        setLiveConnections((prev) =>
          prev.map((conn) =>
            conn.connectionId === updated.connection_id
              ? {
                  ...conn,
                  status: updated.status,
                  respondedAt: updated.responded_at,
                }
              : conn,
          ),
        );
        if (params.action === "accept") {
          void notifyConnectionAccepted(params.connectionId);
        }
      }
      if (
        currentUserIdRef.current !== startingUserId ||
        accountLifetimeIdRef.current !== startingAccountLifetime
      ) {
        return;
      }
      await refreshLiveConnections().catch(() => undefined);
    },
    [authSession?.user?.id, refreshLiveConnections],
  );

  const getWhatsappHandoffLink = useCallback(async (connectionId: string) => {
    return fetchLiveWhatsappHandoffLink(connectionId);
  }, []);

  const visibleLiveConnections = useMemo(() => {
    const blocked = new Set(state.blockedHouseholdIds);
    return liveConnections.filter((conn) => !blocked.has(conn.counterpartHouseholdId));
  }, [liveConnections, state.blockedHouseholdIds]);

  const liveConnectionsByUserId = useMemo(
    () => indexConnectionsByCounterpartUserId(visibleLiveConnections),
    [visibleLiveConnections],
  );

  const vouchMember = useCallback(
    async (userId: string) => {
      const startingUserId = authSession?.user?.id ?? null;
      const startingAccountLifetime = accountLifetimeIdRef.current;
      const liveConn = liveConnectionsByUserId[userId];
      if (getSupabaseClient() && startingUserId) {
        if (!liveConn || liveConn.status !== "accepted") {
          throw new Error("Mutual connection required before vouching.");
        }
        const eligibility = getVouchEligibility(liveConn.respondedAt);
        if (!eligibility.eligible) {
          throw new Error("Vouching unlocks 48 hours after connecting.");
        }
        const res = await vouchLiveUser(userId);
        if (
          currentUserIdRef.current !== startingUserId ||
          accountLifetimeIdRef.current !== startingAccountLifetime
        ) {
          return;
        }
        vouchMutationGenRef.current += 1;
        connectionsRequestGenRef.current += 1;
        connectedHouseholdsGenRef.current += 1;
        pendingVouchSyncRef.current = null;
        setLiveHouseholds((prev) =>
          prev.map((hh) => ({
            ...hh,
            members: hh.members.map((m) =>
              m.userId === res.vouched_user_id ? { ...m, vouchCount: res.vouch_count } : m,
            ),
          })),
        );
        setConnectedHouseholds((prev) =>
          prev.map((hh) => ({
            ...hh,
            members: hh.members.map((m) =>
              m.userId === res.vouched_user_id ? { ...m, vouchCount: res.vouch_count } : m,
            ),
          })),
        );
        setLiveConnections((prev) =>
          prev.map((conn) =>
            conn.counterpartUserId === res.vouched_user_id
              ? { ...conn, counterpartVouchCount: res.vouch_count }
              : conn,
          ),
        );
      } else {
        vouchMutationGenRef.current += 1;
      }
      trackedDispatch({
        type: "VOUCH_MEMBER",
        userId,
        isLiveAccepted: liveConn?.status === "accepted",
      });
      await Promise.allSettled([refreshLiveDiscovery(), refreshLiveConnections()]);
    },
    [
      authSession?.user?.id,
      liveConnectionsByUserId,
      refreshLiveConnections,
      refreshLiveDiscovery,
      trackedDispatch,
    ],
  );

  const dismissVouchPrompt = useCallback((userId: string) => {
    setDismissedVouchUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
  }, []);

  const blockHousehold = useCallback(
    async (params: { householdId: string; memberUserIds: readonly string[] }) => {
      const initiatingUserId = authSession?.user?.id ?? null;
      const initiatingLifetimeId = accountLifetimeIdRef.current;
      blockedMembersByHouseholdRef.current.set(params.householdId, params.memberUserIds);
      if (getSupabaseClient() && initiatingUserId && params.memberUserIds.length > 0) {
        await Promise.all(params.memberUserIds.map((userId) => blockLiveUser(userId)));
      }
      if (
        currentUserIdRef.current !== initiatingUserId ||
        accountLifetimeIdRef.current !== initiatingLifetimeId
      ) {
        return;
      }
      trackedDispatch({
        type: "BLOCK_HOUSEHOLD",
        ...params,
        timestamp: new Date().toISOString(),
      });
      connectionsRequestGenRef.current += 1;
      connectedHouseholdsGenRef.current += 1;
      setLiveHouseholds((prev) => prev.filter((h) => h.householdId !== params.householdId));
      setConnectedHouseholds((prev) => prev.filter((h) => h.householdId !== params.householdId));
      setLiveConnections((prev) =>
        prev.filter((conn) => conn.counterpartHouseholdId !== params.householdId),
      );
      void refreshLiveConnections().catch(() => undefined);
    },
    [authSession?.user?.id, refreshLiveConnections, trackedDispatch],
  );

  const unblockHousehold = useCallback(
    async (householdId: string) => {
      const initiatingUserId = authSession?.user?.id ?? null;
      const initiatingLifetimeId = accountLifetimeIdRef.current;
      if (getSupabaseClient() && initiatingUserId) {
        await unblockLiveHousehold(householdId);
      }
      if (
        currentUserIdRef.current !== initiatingUserId ||
        accountLifetimeIdRef.current !== initiatingLifetimeId
      ) {
        return;
      }
      const memberUserIds = blockedMembersByHouseholdRef.current.get(householdId);
      blockedMembersByHouseholdRef.current.delete(householdId);
      trackedDispatch({
        type: "UNBLOCK_HOUSEHOLD",
        householdId,
        memberUserIds,
      });
      await Promise.allSettled([refreshLiveDiscovery(), refreshLiveConnections()]);
    },
    [authSession?.user?.id, refreshLiveConnections, refreshLiveDiscovery, trackedDispatch],
  );

  const updateMyHometown = useCallback(
    async (origin: GujaratLocation) => {
      const initiatingUserId = authSession?.user?.id ?? null;
      const initiatingLifetimeId = accountLifetimeIdRef.current;
      let nextVerified = false;
      if (getSupabaseClient() && initiatingUserId) {
        const result = await updateLiveMyHometown(origin.id);
        nextVerified = result.is_hometown_visit_verified;
      }
      if (
        currentUserIdRef.current !== initiatingUserId ||
        accountLifetimeIdRef.current !== initiatingLifetimeId
      ) {
        return;
      }
      locationMutationGenRef.current += 1;
      trackedDispatch({ type: "SELECT_ORIGIN", origin });
      setMyHousehold((prev) => (prev ? { ...prev, isHometownVisitVerified: nextVerified } : prev));
      await Promise.allSettled([refreshLiveDiscovery(), refreshLiveConnections()]);
    },
    [authSession?.user?.id, refreshLiveConnections, refreshLiveDiscovery, trackedDispatch],
  );

  const updateHouseholdLocation = useCallback(
    async (gps: RawGpsFix): Promise<{ neighborhoodName: string; isVerifiedLocal: boolean }> => {
      const initiatingUserId = authSession?.user?.id ?? null;
      const initiatingLifetimeId = accountLifetimeIdRef.current;
      const updated = await updateLiveHouseholdLocation(gps);
      const neighborhoodName = updated.neighborhoodName?.trim() || "San Antonio";
      if (
        currentUserIdRef.current !== initiatingUserId ||
        accountLifetimeIdRef.current !== initiatingLifetimeId
      ) {
        return { neighborhoodName, isVerifiedLocal: updated.isVerifiedLocal };
      }
      locationMutationGenRef.current += 1;
      trackedDispatch({
        type: "UPDATE_CONFIRMED_NEIGHBORHOOD",
        neighborhood: {
          label: neighborhoodName,
          fuzzedCenter: { lat: updated.publicLat, lng: updated.publicLng },
        },
      });
      setMyHousehold((prev) =>
        prev
          ? {
              ...prev,
              neighborhoodName,
              isVerifiedLocal: updated.isVerifiedLocal,
            }
          : prev,
      );
      await Promise.allSettled([refreshLiveDiscovery(), refreshLiveConnections()]);
      return { neighborhoodName, isVerifiedLocal: updated.isVerifiedLocal };
    },
    [authSession?.user?.id, refreshLiveConnections, refreshLiveDiscovery, trackedDispatch],
  );

  const reportMember = useCallback(
    async (userId: string, reasonCode: ReportReasonCode) => {
      if (getSupabaseClient() && authSession?.user?.id) {
        await reportLiveUser({ reportedUserId: userId, reasonCode });
      }
      trackedDispatch({ type: "REPORT_MEMBER", userId, reasonCode });
    },
    [authSession?.user?.id, trackedDispatch],
  );

  const clearLocalSessionAndFlow = useCallback(() => {
    authSyncGenerationRef.current += 1;
    discoveryRequestGenRef.current += 1;
    connectionsRequestGenRef.current += 1;
    connectedHouseholdsGenRef.current += 1;
    communityPinsGenRef.current += 1;
    currentUserIdRef.current = null;
    accountLifetimeIdRef.current += 1;
    blockedMembersByHouseholdRef.current.clear();
    setIsLoadingDiscovery(false);
    setIsLoadingConnections(false);
    setDiscoveryError(null);
    setIsLoadingCommunityPins(false);
    setCommunityPinsError(null);
    setCommunityPins([]);
    setCommunityPinCategory(null);
    setCanPersist(true);
    setAuthSession(null);
    setScopedAccountStatus(null);
    setMyHousehold(null);
    setMyProfile(null);
    setLiveHouseholds([]);
    setConnectedHouseholds([]);
    setLiveConnections([]);
    setMapCameraTarget((prev) => ({
      center: SAN_ANTONIO_DEFAULT_CENTER,
      zoomLevel: SAN_ANTONIO_DEFAULT_ZOOM,
      key: prev.key > 0 ? prev.key + 1 : 0,
    }));
    setDismissedVouchUserIds([]);
    pendingVouchSyncRef.current = null;
    vouchMutationGenRef.current += 1;
    setDiscoveryError(null);
    trackedDispatch({ type: "RESET_FLOW" });
    void AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  }, [trackedDispatch]);

  const setWhatsappAlertsOptIn = useCallback(
    async (enabled: boolean) => {
      const userId = authSession?.user?.id;
      if (!userId || !getSupabaseClient()) {
        return;
      }
      let previousValue: boolean | undefined;
      setMyHousehold((prev) => {
        if (!prev) {
          return prev;
        }
        previousValue = prev.whatsappAlertsOptIn;
        return { ...prev, whatsappAlertsOptIn: enabled };
      });
      try {
        await updateWhatsappAlertsOptIn(userId, enabled);
      } catch (err) {
        if (currentUserIdRef.current === userId && previousValue !== undefined) {
          setMyHousehold((prev) =>
            prev ? { ...prev, whatsappAlertsOptIn: previousValue! } : prev,
          );
        }
        throw err;
      }
    },
    [authSession?.user?.id],
  );

  const applyTrustFlags = useCallback(
    (flags: { isVerifiedLocal: boolean; isHometownVisitVerified: boolean }) => {
      setMyHousehold((prev) => {
        if (!prev) {
          return prev;
        }
        if (
          prev.isVerifiedLocal === flags.isVerifiedLocal &&
          prev.isHometownVisitVerified === flags.isHometownVisitVerified
        ) {
          return prev;
        }
        return {
          ...prev,
          isVerifiedLocal: flags.isVerifiedLocal,
          isHometownVisitVerified: flags.isHometownVisitVerified,
        };
      });
    },
    [],
  );

  useForegroundGpsHeartbeat({
    enabled: Boolean(
      isHydrated &&
      authSession?.user &&
      myHousehold &&
      (accountStatus === "active" || accountStatus === "paused"),
    ),
    userId: authSession?.user?.id ?? null,
    onHeartbeatResult: applyTrustFlags,
  });

  const signOut = useCallback(async () => {
    const startingGeneration = authSyncGenerationRef.current;
    const userId = currentUserIdRef.current;
    if (userId) {
      await unregisterPushTokenAsync(userId).catch(() => undefined);
    }
    await signOutAuthProviders();
    if (authSyncGenerationRef.current === startingGeneration || currentUserIdRef.current === null) {
      clearLocalSessionAndFlow();
    }
  }, [clearLocalSessionAndFlow]);

  const deleteAccount = useCallback(async () => {
    const startingGeneration = authSyncGenerationRef.current;
    const userId = currentUserIdRef.current;
    if (userId) {
      await unregisterPushTokenAsync(userId).catch(() => undefined);
    }
    const result = await deleteCurrentAccount();
    if (authSyncGenerationRef.current === startingGeneration || currentUserIdRef.current === null) {
      clearLocalSessionAndFlow();
    }
    return result;
  }, [clearLocalSessionAndFlow]);

  const resetPrototypeFlow = useCallback(() => {
    void signOutAuthProviders();
    clearLocalSessionAndFlow();
  }, [clearLocalSessionAndFlow]);

  const acceptedConnections = useMemo(
    () =>
      visibleLiveConnections
        .filter((conn) => conn.status === "accepted")
        .sort((a, b) => {
          const aMs = Date.parse(a.respondedAt ?? a.createdAt) || 0;
          const bMs = Date.parse(b.respondedAt ?? b.createdAt) || 0;
          return bMs - aMs;
        }),
    [visibleLiveConnections],
  );

  const incomingPendingRequests = useMemo(
    () =>
      visibleLiveConnections.filter(
        (conn) => conn.direction === "incoming" && conn.status === "pending",
      ),
    [visibleLiveConnections],
  );

  const outgoingPendingRequests = useMemo(
    () =>
      visibleLiveConnections.filter(
        (conn) => conn.direction === "outgoing" && conn.status === "pending",
      ),
    [visibleLiveConnections],
  );

  const acceptedHouseholdIds = useMemo(() => {
    const ids = new Set<string>();
    for (const conn of acceptedConnections) {
      ids.add(conn.counterpartHouseholdId);
    }
    return ids;
  }, [acceptedConnections]);

  const circleMapHouseholds = useMemo(() => {
    const blocked = new Set(state.blockedHouseholdIds);
    const pins: MatchedHouseholdPin[] = [];
    for (const hh of connectedHouseholds) {
      if (blocked.has(hh.householdId) || !acceptedHouseholdIds.has(hh.householdId)) {
        continue;
      }
      const pin = toActiveMatchedHouseholdPin(hh);
      if (pin) {
        pins.push(pin);
      }
    }
    return pins;
  }, [acceptedHouseholdIds, connectedHouseholds, state.blockedHouseholdIds]);

  const householdConnectionBadges = useMemo(() => {
    const blocked = new Set(state.blockedHouseholdIds);
    const badges: Record<string, HouseholdConnectionBadge> = {};
    const membersByHousehold = new Map<string, string[]>();

    for (const hh of liveHouseholds) {
      if (blocked.has(hh.householdId)) {
        continue;
      }
      membersByHousehold.set(
        hh.householdId,
        hh.members.map((m) => m.userId),
      );
    }
    for (const hh of connectedHouseholds) {
      if (blocked.has(hh.householdId)) {
        continue;
      }
      const existing = membersByHousehold.get(hh.householdId) ?? [];
      const merged = new Set([...existing, ...hh.members.map((m) => m.userId)]);
      membersByHousehold.set(hh.householdId, Array.from(merged));
    }

    for (const [householdId, memberUserIds] of membersByHousehold) {
      const badge = getHouseholdConnectionBadge(memberUserIds, liveConnectionsByUserId);
      if (badge) {
        badges[householdId] = badge;
      }
    }
    return badges;
  }, [connectedHouseholds, liveConnectionsByUserId, liveHouseholds, state.blockedHouseholdIds]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        setVouchClockMs(Date.now());
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    const MAX_TIMEOUT_MS = 2_147_483_647;
    const vouchedSet = new Set(state.vouchedUserIds);
    let nextDelayMs: number | null = null;

    for (const conn of visibleLiveConnections) {
      if (conn.status !== "accepted" || vouchedSet.has(conn.counterpartUserId)) {
        continue;
      }
      const eligibility = getVouchEligibility(conn.respondedAt, vouchClockMs);
      if (!eligibility.eligible && eligibility.remainingMs > 0) {
        if (nextDelayMs === null || eligibility.remainingMs < nextDelayMs) {
          nextDelayMs = eligibility.remainingMs;
        }
      }
    }

    if (nextDelayMs === null) {
      return;
    }

    const timer = setTimeout(
      () => {
        setVouchClockMs(Date.now());
      },
      Math.min(nextDelayMs + 50, MAX_TIMEOUT_MS),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [state.vouchedUserIds, visibleLiveConnections, vouchClockMs]);

  const eligibleVouchCandidates = useMemo(
    () =>
      getEligibleVouchCandidates(
        visibleLiveConnections,
        state.vouchedUserIds,
        dismissedVouchUserIds,
        vouchClockMs,
      ),
    [dismissedVouchUserIds, state.vouchedUserIds, visibleLiveConnections, vouchClockMs],
  );

  const value = useMemo<AppFlowContextValue>(
    () => ({
      state,
      isHydrated,
      authSession,
      accountStatus,
      myHousehold,
      myProfile,
      liveHouseholds,
      connectedHouseholds,
      circleMapHouseholds,
      acceptedHouseholdIds,
      householdConnectionBadges,
      liveConnectionsByUserId,
      acceptedConnections,
      incomingPendingRequests,
      outgoingPendingRequests,
      eligibleVouchCandidates,
      mapCameraTarget,
      vouchClockMs,
      isLoadingDiscovery,
      isLoadingConnections,
      discoveryError,
      communityPins,
      showCommunityPins,
      communityPinCategory,
      isLoadingCommunityPins,
      communityPinsError,
      dispatch: trackedDispatch,
      confirmNeighborhood,
      openAuthForIntent,
      completeAuth,
      completePersonalization,
      updateMyProfile,
      updateFilters,
      setMapRegion,
      toggleMapRegion,
      requestMapFocus,
      toggleGhostMode,
      refreshLiveDiscovery,
      refreshLiveConnections,
      sendConnectionRequest,
      withdrawConnectionRequest,
      respondToConnectionRequest,
      getWhatsappHandoffLink,
      vouchMember,
      dismissVouchPrompt,
      blockHousehold,
      unblockHousehold,
      reportMember,
      setWhatsappAlertsOptIn,
      updateMyHometown,
      updateHouseholdLocation,
      applyTrustFlags,
      refreshCommunityPins,
      toggleShowCommunityPins,
      setCommunityPinCategory,
      endorseCommunityPin,
      reportCommunityPin,
      addCommunityPin,
      signOut,
      deleteAccount,
      resetPrototypeFlow,
    }),
    [
      state,
      isHydrated,
      authSession,
      accountStatus,
      myHousehold,
      myProfile,
      liveHouseholds,
      connectedHouseholds,
      circleMapHouseholds,
      acceptedHouseholdIds,
      householdConnectionBadges,
      liveConnectionsByUserId,
      acceptedConnections,
      incomingPendingRequests,
      outgoingPendingRequests,
      eligibleVouchCandidates,
      mapCameraTarget,
      vouchClockMs,
      isLoadingDiscovery,
      isLoadingConnections,
      discoveryError,
      communityPins,
      showCommunityPins,
      communityPinCategory,
      isLoadingCommunityPins,
      communityPinsError,
      trackedDispatch,
      confirmNeighborhood,
      openAuthForIntent,
      completeAuth,
      completePersonalization,
      updateMyProfile,
      updateFilters,
      setMapRegion,
      toggleMapRegion,
      requestMapFocus,
      toggleGhostMode,
      refreshLiveDiscovery,
      refreshLiveConnections,
      sendConnectionRequest,
      withdrawConnectionRequest,
      respondToConnectionRequest,
      getWhatsappHandoffLink,
      vouchMember,
      dismissVouchPrompt,
      blockHousehold,
      unblockHousehold,
      reportMember,
      setWhatsappAlertsOptIn,
      updateMyHometown,
      updateHouseholdLocation,
      applyTrustFlags,
      refreshCommunityPins,
      toggleShowCommunityPins,
      setCommunityPinCategory,
      endorseCommunityPin,
      reportCommunityPin,
      addCommunityPin,
      signOut,
      deleteAccount,
      resetPrototypeFlow,
    ],
  );

  return <AppFlowContext.Provider value={value}>{children}</AppFlowContext.Provider>;
}

export function useAppFlow(): AppFlowContextValue {
  const ctx = useContext(AppFlowContext);
  if (!ctx) {
    throw new Error("useAppFlow must be used within an AppFlowProvider");
  }
  return ctx;
}
