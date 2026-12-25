import { z } from "zod";
import {
  ICEBREAKER_MAX_LENGTH,
  MAX_CURRENT_RADIUS_METERS,
  type AgeBracket,
  type ConnectionRelationshipType,
  type ConnectionStatus,
  type LifeStage,
} from "./enums";
import type { GujaratLocation } from "./locations";
import {
  buildHouseholdInviteUrl,
  type ConnectionMapView,
  type DiscoveryFilters,
} from "./navigation";
import {
  MAX_MATCH_RESULTS,
  METERS_PER_MILE,
  haversineDistanceMeters,
  memberMatchesOrigin,
  type LatLng,
  type MatchedHouseholdPin,
  type PublicHouseholdPin,
} from "./spatial";

export const AGE_BRACKET_LABELS: Record<AgeBracket, string> = {
  "20s": "20s",
  "30s": "30s",
  "40s": "40s",
  "50s": "50s",
  "60_plus": "60+",
};

export const LIFE_STAGE_LABELS: Record<LifeStage, string> = {
  solo_student: "Solo",
  couple: "Couple",
  family_young_kids: "Young Kids",
  family_teens: "Teens",
  empty_nester_senior: "Seniors",
};

export const CONNECTION_RELATIONSHIP_LABELS: Record<ConnectionRelationshipType, string> = {
  neighbor_intro: "Neighbor",
  known_friend: "Known Friend",
};

export const CONNECTION_MAP_VIEW_LABELS: Record<ConnectionMapView, string> = {
  all: "All Neighbors",
  my_circle: "My Circle",
  new_neighbors: "New Neighbors",
};

export const REPORT_REASON_OPTIONS = [
  { code: "fake_location", label: "Suspicious / fake location" },
  { code: "spam", label: "Spam or unsolicited links" },
  { code: "harassment", label: "Inappropriate behavior" },
  { code: "impersonation", label: "Impersonation / fake profile" },
] as const;

export const ReportReasonCodeSchema = z.enum([
  "fake_location",
  "spam",
  "harassment",
  "impersonation",
]);
export type ReportReasonCode = z.infer<typeof ReportReasonCodeSchema>;

// Mirrors supabase/migrations/20261122171805_initial_schema.sql & 20261128140000_step3_edge_atomicity_and_constraints.sql
export const ICEBREAKER_URL_REGEX = /(https?:\/\/|(^|[^a-z0-9])(wa|t)\.me)/i;
export const ICEBREAKER_PHONE_REGEX = /(\+?[0-9][ ().-]{0,2}){10,}/;

export function hasBlockedPhoneNumber(text: string): boolean {
  const withoutIsoDates = text.replace(
    /(^|[^0-9])(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}(?=$|[^0-9])/g,
    "$1 ",
  );
  return /[0-9]{10,}/.test(withoutIsoDates.replace(/[+(). \t\r\n\u00A0-]/g, ""));
}

export const IcebreakerSchema = z
  .string()
  .trim()
  .min(1, "Write or pick a short greeting first.")
  .max(ICEBREAKER_MAX_LENGTH, `Keep greetings under ${ICEBREAKER_MAX_LENGTH} characters.`)
  .refine((text) => !ICEBREAKER_URL_REGEX.test(text), {
    message: "Links (http, wa.me, t.me) are blocked before mutual acceptance.",
  })
  .refine((text) => !hasBlockedPhoneNumber(text), {
    message: "Phone numbers are blocked before mutual acceptance.",
  });

export const OptionalKnownFriendNoteSchema = z
  .string()
  .trim()
  .max(ICEBREAKER_MAX_LENGTH, `Keep notes under ${ICEBREAKER_MAX_LENGTH} characters.`)
  .refine((text) => text.length === 0 || !ICEBREAKER_URL_REGEX.test(text), {
    message: "Links (http, wa.me, t.me) are blocked before mutual acceptance.",
  })
  .refine((text) => text.length === 0 || !hasBlockedPhoneNumber(text), {
    message: "Phone numbers are blocked before mutual acceptance.",
  });

export function validateIcebreaker(
  raw: string,
): { ok: true; text: string } | { ok: false; error: string } {
  const parsed = IcebreakerSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid greeting message.",
    };
  }
  return { ok: true, text: parsed.data };
}

export function validateKnownFriendNote(
  raw: string,
): { ok: true; text: string | null } | { ok: false; error: string } {
  const parsed = OptionalKnownFriendNoteSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid note.",
    };
  }
  return { ok: true, text: parsed.data.length > 0 ? parsed.data : null };
}

function clampPresetText(candidate: string): string {
  const trimmed = candidate.trim();
  if (trimmed.length <= ICEBREAKER_MAX_LENGTH) {
    return trimmed;
  }
  let out = "";
  for (const ch of trimmed) {
    if (out.length + ch.length > ICEBREAKER_MAX_LENGTH - 1) {
      break;
    }
    out += ch;
  }
  return `${out.trimEnd()}…`;
}

/**
 * Generates 3 1-tap Gujarati/English icebreakers guaranteed to satisfy the 140-char
 * and anti-link/phone guardrails.
 */
export function buildIcebreakerPresets(params: {
  firstName: string;
  hometownName: string;
  neighborhoodName: string;
  sharedInterests: readonly string[];
}): string[] {
  const cityLabel = params.hometownName.split(",")[0]?.trim() || params.hometownName;
  const firstInterest = params.sharedInterests[0];

  const candidates = [
    `Kem cho ${params.firstName}! Saw you're from ${cityLabel} and near ${params.neighborhoodName} — would love to connect!`,
    firstInterest
      ? `Namaste ${params.firstName}! Fellow Gujarati near ${params.neighborhoodName} into ${firstInterest} — let's say hello!`
      : `Namaste ${params.firstName}! We live near ${params.neighborhoodName} and would love to meet neighbors from Gujarat.`,
    `Hi ${params.firstName}! Always great finding families from ${cityLabel} here in San Antonio. Would love to connect!`,
  ];

  return candidates
    .map((line) => clampPresetText(line))
    .filter((line) => validateIcebreaker(line).ok);
}

/**
 * Generates short optional 1-tap notes for the "Already Know Each Other" flow,
 * guaranteed to satisfy length and anti-link/phone guardrails.
 */
export function buildKnownFriendPresets(params: {
  firstName: string;
  neighborhoodName: string;
}): string[] {
  const candidates = [
    `Hey ${params.firstName}! Spotted you on Second Home — let's link up in our circle!`,
    `Didn't realize you're near ${params.neighborhoodName}! Small world — confirm so we're connected here.`,
    `Kem cho ${params.firstName}! Adding you to my Second Home circle.`,
  ];

  return candidates
    .map((line) => clampPresetText(line))
    .filter((line) => validateKnownFriendNote(line).ok);
}

export type HouseholdConnectionBadge =
  "known_friend" | "connected" | "incoming_pending" | "outgoing_pending" | null;

export type IndexableConnection = {
  counterpartUserId: string;
  status: ConnectionStatus;
  direction: "incoming" | "outgoing";
  relationshipType: ConnectionRelationshipType;
  createdAt: string;
  respondedAt: string | null;
};

const CONNECTION_STATUS_PRIORITY: Record<ConnectionStatus, number> = {
  accepted: 4,
  pending: 3,
  declined: 2,
  blocked: 1,
};

function connectionTimestampMs(
  conn: Pick<IndexableConnection, "createdAt" | "respondedAt">,
): number {
  const ts = conn.respondedAt ?? conn.createdAt;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Indexes connection rows by counterpart user id with deterministic precedence:
 * accepted > pending > declined > blocked, breaking ties by newest timestamp.
 */
export function indexConnectionsByCounterpartUserId<T extends IndexableConnection>(
  connections: readonly T[],
): Record<string, T> {
  const map: Record<string, T> = {};

  for (const conn of connections) {
    const existing = map[conn.counterpartUserId];
    if (!existing) {
      map[conn.counterpartUserId] = conn;
      continue;
    }

    const nextPriority = CONNECTION_STATUS_PRIORITY[conn.status];
    const existingPriority = CONNECTION_STATUS_PRIORITY[existing.status];
    if (
      nextPriority > existingPriority ||
      (nextPriority === existingPriority &&
        connectionTimestampMs(conn) > connectionTimestampMs(existing))
    ) {
      map[conn.counterpartUserId] = conn;
    }
  }

  return map;
}

/**
 * Resolves the highest-priority map/tray badge across all members of a household:
 * known_friend (accepted) > connected (accepted) > incoming_pending > outgoing_pending > null.
 */
export function getHouseholdConnectionBadge(
  memberUserIds: readonly string[],
  connectionsByUserId: Readonly<
    Record<
      string,
      Pick<IndexableConnection, "status" | "direction" | "relationshipType"> | undefined
    >
  >,
): HouseholdConnectionBadge {
  let hasConnected = false;
  let hasIncomingPending = false;
  let hasOutgoingPending = false;

  for (const userId of memberUserIds) {
    const conn = connectionsByUserId[userId];
    if (!conn) {
      continue;
    }
    if (conn.status === "accepted") {
      if (conn.relationshipType === "known_friend") {
        return "known_friend";
      }
      hasConnected = true;
    } else if (conn.status === "pending") {
      if (conn.direction === "incoming") {
        hasIncomingPending = true;
      } else {
        hasOutgoingPending = true;
      }
    }
  }

  if (hasConnected) {
    return "connected";
  }
  if (hasIncomingPending) {
    return "incoming_pending";
  }
  if (hasOutgoingPending) {
    return "outgoing_pending";
  }
  return null;
}

/**
 * Filters households rendered on San Antonio and Gujarat maps for the 3-way connection view.
 */
export function filterHouseholdsByConnectionView<T extends { householdId: string }>(params: {
  connectionView: ConnectionMapView;
  discoveryHouseholds: readonly T[];
  circleHouseholds: readonly T[];
  acceptedHouseholdIds: ReadonlySet<string>;
}): T[] {
  const { connectionView, discoveryHouseholds, circleHouseholds, acceptedHouseholdIds } = params;
  if (connectionView === "my_circle") {
    return [...circleHouseholds];
  }
  if (connectionView === "new_neighbors") {
    return discoveryHouseholds.filter((h) => !acceptedHouseholdIds.has(h.householdId));
  }
  return [...discoveryHouseholds];
}

export const PhoneE164Schema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{6,14}$/, "Phone number must be valid E.164 format");

/**
 * Builds the `wa.me` handoff deep link matching `get_whatsapp_handoff_link` in SQL.
 */
export function buildWhatsappHandoffUrl(params: {
  phoneE164: string;
  recipientFirstName: string;
  hometownDistrict: string;
}): string {
  const validPhone = PhoneE164Schema.parse(params.phoneE164);
  const digits = validPhone.slice(1);
  const safeName = params.recipientFirstName.trim() || "neighbor";
  const safeDistrict = params.hometownDistrict.trim() || "Gujarat";
  const greeting = `Kem cho ${safeName}! Connected via our ${safeDistrict} neighborhood map in San Antonio.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(greeting)}`;
}

/**
 * Builds the 1-tap WhatsApp share link for Flow B Step 5 ("Add Spouse / Family in Your Home").
 */
export function buildHouseholdInviteWhatsappUrl(inviteCode: string, baseUrl?: string): string {
  const inviteUrl = buildHouseholdInviteUrl(inviteCode, baseUrl);
  const text = `Join our household pin on Second Home so neighbors from both our Gujarat hometowns can find us in San Antonio: ${inviteUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Client-side mirror of `find_matching_households` (including Step 2 EXISTS multi-origin
 * semantics, Guardrail #7 clamps, and blocked-household exclusion).
 */
export function evaluateDiscoveryMatches(params: {
  households: readonly PublicHouseholdPin[];
  neighborhoodCenter: LatLng;
  selectedOrigin: GujaratLocation | null;
  filters: DiscoveryFilters;
  blockedHouseholdIds?: ReadonlySet<string>;
}): MatchedHouseholdPin[] {
  const { households, neighborhoodCenter, selectedOrigin, filters, blockedHouseholdIds } = params;
  const clampedRadiusMeters = Math.min(
    Math.max(0, filters.radiusMiles * METERS_PER_MILE),
    MAX_CURRENT_RADIUS_METERS,
  );

  const matched: MatchedHouseholdPin[] = [];

  for (const household of households) {
    if (blockedHouseholdIds?.has(household.householdId)) {
      continue;
    }

    if (filters.lifeStages.length > 0 && !filters.lifeStages.includes(household.lifeStage)) {
      continue;
    }

    const distanceMeters = haversineDistanceMeters(neighborhoodCenter, {
      lat: household.publicLat,
      lng: household.publicLng,
    });
    if (distanceMeters > clampedRadiusMeters) {
      continue;
    }

    const matchesExactHometown =
      selectedOrigin !== null &&
      household.members.some((member) => memberMatchesOrigin(member, selectedOrigin));

    // EXISTS semantics: if any member satisfies both origin mode and age filter,
    // keep the household and preserve ALL linked members.
    const hasQualifyingMember = household.members.some((member) => {
      const originOk =
        filters.originMode === "all_gujarat" ||
        selectedOrigin === null ||
        memberMatchesOrigin(member, selectedOrigin);
      const ageOk =
        filters.ageBrackets.length === 0 ||
        (member.ageBracket !== null && filters.ageBrackets.includes(member.ageBracket));
      return originOk && ageOk;
    });

    if (!hasQualifyingMember) {
      continue;
    }

    matched.push({
      ...household,
      distanceMeters,
      distanceMiles: distanceMeters / METERS_PER_MILE,
      matchesExactHometown,
    });
  }

  matched.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return matched.slice(0, MAX_MATCH_RESULTS);
}

export const WAITLIST_TARGET_METROS = [
  "Austin, TX",
  "Dallas-Fort Worth, TX",
  "Houston, TX",
  "Other",
] as const;
export const WaitlistMetroSchema = z.enum(WAITLIST_TARGET_METROS);
export type WaitlistMetro = z.infer<typeof WaitlistMetroSchema>;

const WaitlistEmailSchema = z.string().email();

function isValidWaitlistContact(value: string): boolean {
  if (WaitlistEmailSchema.safeParse(value).success) {
    return true;
  }
  const digits = value.replace(/\D/g, "");
  return /^[0-9+\-().\s]+$/.test(value) && digits.length >= 10 && digits.length <= 15;
}

export const WaitlistSubmissionSchema = z
  .object({
    metro: WaitlistMetroSchema,
    customCity: z.string().trim().max(80).optional(),
    contact: z
      .string()
      .trim()
      .min(1, "Enter an email address or 10-15 digit phone number.")
      .max(120, "Contact info is too long.")
      .refine(isValidWaitlistContact, {
        message: "Enter a valid email address or 10-15 digit phone number.",
      }),
  })
  .superRefine((data, ctx) => {
    if (data.metro === "Other" && (!data.customCity || data.customCity.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customCity"],
        message: "Enter your city name.",
      });
    }
  });
export type WaitlistSubmission = z.infer<typeof WaitlistSubmissionSchema>;

export function validateWaitlistSubmission(
  raw: unknown,
):
  { ok: true; data: WaitlistSubmission & { resolvedCity: string } } | { ok: false; error: string } {
  const parsed = WaitlistSubmissionSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please check your waitlist details.",
    };
  }
  const resolvedCity =
    parsed.data.metro === "Other" ? (parsed.data.customCity ?? "your city") : parsed.data.metro;
  return {
    ok: true,
    data: {
      ...parsed.data,
      resolvedCity,
    },
  };
}
