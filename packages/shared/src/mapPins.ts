import type { HouseholdConnectionBadge } from "./discovery";
import type { GujaratProjectedPin, MatchedHouseholdPin } from "./spatial";

export const MAP_CLUSTER_RADIUS = 44;
export const MAP_CLUSTER_MAX_ZOOM = 13;

export const DISCOVERY_PIN_LABEL_MIN_ZOOM = 12.5;
export const GUJARAT_PIN_LABEL_MIN_ZOOM = 11.5;
export const COMMUNITY_PIN_LABEL_MIN_ZOOM = 13;

export const MAP_PIN_PALETTE = ["#973311", "#32685A", "#D9822B", "#6D3B8E", "#B84A27"] as const;

export const CONNECTION_BADGE_COLORS: Record<Exclude<HouseholdConnectionBadge, null>, string> = {
  known_friend: "#4F46E5",
  connected: "#16A34A",
  incoming_pending: "#0284C7",
  outgoing_pending: "#8B716A",
};

export type PointFeature<TProperties> = {
  type: "Feature";
  id?: string;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: TProperties;
};

export type PointFeatureCollection<TProperties> = {
  type: "FeatureCollection";
  features: PointFeature<TProperties>[];
};

export type DiscoveryPinFeatureProperties = {
  householdId: string;
  shortLabel: string;
  initial: string;
  memberCount: number;
  isVerifiedLocal: boolean;
  connectionBadge: Exclude<HouseholdConnectionBadge, null> | "";
  pinColor: string;
};

export type GujaratPinFeatureProperties = {
  pinId: string;
  householdId: string;
  shortLabel: string;
  initial: string;
  memberCount: number;
  isMultiOriginHousehold: boolean;
  isVerifiedLocal: boolean;
  connectionBadge: Exclude<HouseholdConnectionBadge, null> | "";
  pinColor: string;
};

export type BlurredPinFeatureProperties = {
  householdId: string;
  memberCount: number;
  pinColor: string;
};

export function getShortHouseholdLabel(displayLabel: string): string {
  const firstWord = displayLabel.trim().split(/\s+/)[0];
  return firstWord && firstWord.length > 0 ? firstWord : displayLabel;
}

export function getLeadMemberInitial(
  members: readonly { firstName: string }[],
  fallbackLabel: string,
): string {
  const lead = members[0]?.firstName?.trim();
  if (lead && lead.length > 0) {
    return lead[0]!.toUpperCase();
  }
  const fallback = fallbackLabel.trim();
  return fallback.length > 0 ? fallback[0]!.toUpperCase() : "?";
}

export function resolvePinColor(index: number, badge: HouseholdConnectionBadge): string {
  if (badge) {
    return CONNECTION_BADGE_COLORS[badge];
  }
  return MAP_PIN_PALETTE[Math.abs(index) % MAP_PIN_PALETTE.length] ?? MAP_PIN_PALETTE[0];
}

export function shouldOpenClusterPicker(params: {
  currentZoom: number;
  expansionZoom: number | null;
  clusterMaxZoom?: number;
}): boolean {
  const { currentZoom, expansionZoom, clusterMaxZoom = MAP_CLUSTER_MAX_ZOOM } = params;
  if (expansionZoom === null || !Number.isFinite(expansionZoom)) {
    return true;
  }
  if (currentZoom >= clusterMaxZoom - 0.1) {
    return true;
  }
  return expansionZoom <= currentZoom + 0.15;
}

/**
 * Extracts deduplicated non-empty `properties.householdId` values from a raw
 * GeoJSON FeatureCollection or feature array, skipping cluster features and
 * ignoring malformed entries.
 */
export function extractUniqueHouseholdIdsFromFeatures(features: unknown): string[] {
  let list: unknown;
  if (Array.isArray(features)) {
    list = features;
  } else if (features && typeof features === "object") {
    list = (features as { features?: unknown }).features;
  }
  if (!Array.isArray(list)) {
    return [];
  }

  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const props = (item as { properties?: unknown }).properties;
    if (!props || typeof props !== "object") {
      continue;
    }
    if ((props as { cluster?: unknown }).cluster === true) {
      continue;
    }
    const householdId = (props as { householdId?: unknown }).householdId;
    if (typeof householdId === "string" && householdId.length > 0 && !seen.has(householdId)) {
      seen.add(householdId);
      ids.push(householdId);
    }
  }
  return ids;
}

export function buildDiscoveryPinsGeoJSON(
  pins: readonly MatchedHouseholdPin[],
  badges?: Readonly<Record<string, HouseholdConnectionBadge>>,
): PointFeatureCollection<DiscoveryPinFeatureProperties> {
  return {
    type: "FeatureCollection",
    features: pins.map((pin, index) => {
      const badge = badges?.[pin.householdId] ?? null;
      return {
        type: "Feature",
        id: pin.householdId,
        geometry: {
          type: "Point",
          coordinates: [pin.publicLng, pin.publicLat],
        },
        properties: {
          householdId: pin.householdId,
          shortLabel: getShortHouseholdLabel(pin.displayLabel),
          initial: getLeadMemberInitial(pin.members, pin.displayLabel),
          memberCount: pin.members.length,
          isVerifiedLocal: pin.isVerifiedLocal,
          connectionBadge: badge ?? "",
          pinColor: resolvePinColor(index, badge),
        },
      };
    }),
  };
}

export function buildGujaratPinsGeoJSON(
  pins: readonly GujaratProjectedPin[],
  badges?: Readonly<Record<string, HouseholdConnectionBadge>>,
): PointFeatureCollection<GujaratPinFeatureProperties> {
  return {
    type: "FeatureCollection",
    features: pins.map((pin, index) => {
      const badge = badges?.[pin.householdId] ?? null;
      return {
        type: "Feature",
        id: pin.pinId,
        geometry: {
          type: "Point",
          coordinates: [pin.lng, pin.lat],
        },
        properties: {
          pinId: pin.pinId,
          householdId: pin.householdId,
          shortLabel: getShortHouseholdLabel(pin.displayLabel),
          initial: getLeadMemberInitial(pin.members, pin.displayLabel),
          memberCount: pin.members.length,
          isMultiOriginHousehold: pin.isMultiOriginHousehold,
          isVerifiedLocal: pin.isVerifiedLocal,
          connectionBadge: badge ?? "",
          pinColor: resolvePinColor(index, badge),
        },
      };
    }),
  };
}

/**
 * Privacy-safe GeoJSON collection for pre-auth blurred preview pins.
 * Deliberately omits names, hometowns, and personal details.
 */
export function buildBlurredPinsGeoJSON(
  pins: readonly MatchedHouseholdPin[],
): PointFeatureCollection<BlurredPinFeatureProperties> {
  return {
    type: "FeatureCollection",
    features: pins.map((pin, index) => ({
      type: "Feature",
      id: pin.householdId,
      geometry: {
        type: "Point",
        coordinates: [pin.publicLng, pin.publicLat],
      },
      properties: {
        householdId: pin.householdId,
        memberCount: pin.members.length,
        pinColor: resolvePinColor(index, null),
      },
    })),
  };
}
