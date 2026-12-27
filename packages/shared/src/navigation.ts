import { z } from "zod";
import {
  AVATAR_URL_MAX_LENGTH,
  AgeBracketSchema,
  ConnectionRecordSchema,
  EntityIdSchema,
  LifeStageSchema,
  type AgeBracket,
  type LifeStage,
} from "./enums";
import { getGujaratLocationById, type GujaratLocation } from "./locations";

export const DEFAULT_APP_ORIGIN = "https://getsecondhome.com";
export const APP_URL_SCHEME = "secondhome";

export const SAN_ANTONIO_DEFAULT_CENTER = {
  lat: 29.5124,
  lng: -98.5742,
} as const;
export const SAN_ANTONIO_DEFAULT_ZOOM = 10.5;

export const GUJARAT_DEFAULT_CENTER = {
  lat: 22.45,
  lng: 71.75,
} as const;
export const GUJARAT_ALL_ZOOM = 6.5;
export const GUJARAT_DISTRICT_ZOOM = 9.0;
export const GUJARAT_TOWN_ZOOM = 10.8;

export const MAP_REGIONS = ["san_antonio", "gujarat"] as const;
export const MapRegionSchema = z.enum(MAP_REGIONS);
export type MapRegion = z.infer<typeof MapRegionSchema>;

export const FUZZ_RADIUS_MIN_MILES = 0.5;
export const FUZZ_RADIUS_MAX_MILES = 1.5;
export const DYNAMIC_ZOOM_MIN_MATCHES = 3;

export const DISCOVERY_RADIUS_OPTIONS_MILES = [2, 5, 10, 25] as const;
export type DiscoveryRadiusMiles = (typeof DISCOVERY_RADIUS_OPTIONS_MILES)[number];

export const ORIGIN_MATCH_MODES = ["exact_town", "all_gujarat"] as const;
export const OriginMatchModeSchema = z.enum(ORIGIN_MATCH_MODES);
export type OriginMatchMode = z.infer<typeof OriginMatchModeSchema>;

export const CONNECTION_MAP_VIEWS = ["all", "my_circle", "new_neighbors"] as const;
export const ConnectionMapViewSchema = z.enum(CONNECTION_MAP_VIEWS);
export type ConnectionMapView = z.infer<typeof ConnectionMapViewSchema>;

export const ONBOARDING_INTERESTS = [
  "Cricket",
  "Garba / Cultural Events",
  "Food & Chai",
  "Tech / Healthcare",
  "Parenting",
] as const;
export const OnboardingInterestSchema = z.enum(ONBOARDING_INTERESTS);
export type OnboardingInterest = z.infer<typeof OnboardingInterestSchema>;

export const APP_FLOW_PHASES = [
  "confirm_neighborhood",
  "select_hometown",
  "blurred_preview",
  "personalize",
  "discovery",
] as const;
export const AppFlowPhaseSchema = z.enum(APP_FLOW_PHASES);
export type AppFlowPhase = z.infer<typeof AppFlowPhaseSchema>;

export const DiscoveryRadiusMilesSchema = z.union([
  z.literal(2),
  z.literal(5),
  z.literal(10),
  z.literal(25),
]);

export const DiscoveryFiltersSchema = z.object({
  originMode: OriginMatchModeSchema.default("exact_town"),
  radiusMiles: DiscoveryRadiusMilesSchema.default(10),
  ageBrackets: z.array(AgeBracketSchema).default([]),
  lifeStages: z.array(LifeStageSchema).default([]),
  connectionView: ConnectionMapViewSchema.default("all"),
});

export type DiscoveryFilters = {
  originMode: OriginMatchMode;
  radiusMiles: DiscoveryRadiusMiles;
  ageBrackets: AgeBracket[];
  lifeStages: LifeStage[];
  connectionView: ConnectionMapView;
};

export const DEFAULT_DISCOVERY_FILTERS: DiscoveryFilters = {
  originMode: "exact_town",
  radiusMiles: 10,
  ageBrackets: [],
  lifeStages: [],
  connectionView: "all",
};

export const InviteCodeSchema = z
  .string()
  .trim()
  .regex(
    /^[a-zA-Z0-9_-]{6,32}$/,
    "Invite code must be 6-32 alphanumeric, hyphen, or underscore characters",
  );

export const HouseholdIdSchema = EntityIdSchema;

/**
 * Only non-sensitive fuzzed display neighborhood metadata may be stored in client state.
 */
export const ConfirmedNeighborhoodSchema = z.object({
  label: z.string().trim().min(1).max(80),
  fuzzedCenter: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
});
export type ConfirmedNeighborhood = z.infer<typeof ConfirmedNeighborhoodSchema>;

export const PersonalizationDraftSchema = z.object({
  ageBracket: AgeBracketSchema.nullable(),
  lifeStage: LifeStageSchema.nullable(),
  interests: z
    .array(OnboardingInterestSchema)
    .max(3)
    .refine((items) => new Set(items).size === items.length, {
      message: "Interests must be unique",
    }),
});
export type PersonalizationDraft = z.infer<typeof PersonalizationDraftSchema>;

export const PersistedFlowSnapshotSchema = z.object({
  phase: AppFlowPhaseSchema,
  confirmedNeighborhood: ConfirmedNeighborhoodSchema.nullable(),
  selectedOriginId: z.string().nullable(),
  pendingInviteCode: InviteCodeSchema.nullable(),
  isAuthenticated: z.boolean(),
  hasCompletedPersonalization: z.boolean(),
  personalization: PersonalizationDraftSchema,
  filters: DiscoveryFiltersSchema,
  isGhostMode: z.boolean().default(false),
  blockedHouseholdIds: z.array(HouseholdIdSchema).default([]),
  vouchedUserIds: z.array(EntityIdSchema).default([]),
  reportedUserIds: z.array(EntityIdSchema).default([]),
  connectionsByUserId: z.record(EntityIdSchema, ConnectionRecordSchema).optional(),
});
export type PersistedFlowSnapshot = z.infer<typeof PersistedFlowSnapshotSchema>;

const OriginIdParamSchema = z.string().trim().min(1).max(128);
const BaseOriginUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((url) => url.startsWith("https://") || url.startsWith("http://"), {
    message: "Base URL must use http:// or https://",
  })
  .refine((url) => !url.includes("?") && !url.includes("#"), {
    message: "Base URL must not include query strings or fragments",
  });

function extractFirstParam(raw: unknown): string | null {
  if (typeof raw === "string") {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    return raw[0];
  }
  return null;
}

/**
 * Validates an incoming `?origin_id=` deep-link parameter against the bundled Gujarat gazetteer.
 */
export function parseOriginDeepLinkParam(raw: unknown): GujaratLocation | null {
  const candidate = extractFirstParam(raw);
  if (candidate === null) {
    return null;
  }
  const parsed = OriginIdParamSchema.safeParse(candidate);
  if (!parsed.success) {
    return null;
  }
  return getGujaratLocationById(parsed.data) ?? null;
}

/**
 * Validates an incoming `/join-household?code=` invite parameter.
 */
export function parseInviteCodeParam(raw: unknown): string | null {
  const candidate = extractFirstParam(raw);
  if (candidate === null) {
    return null;
  }
  const parsed = InviteCodeSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/**
 * Validates a `/household/[id]` route parameter.
 */
export function parseHouseholdIdParam(raw: unknown): string | null {
  const candidate = extractFirstParam(raw);
  if (candidate === null) {
    return null;
  }
  const parsed = HouseholdIdSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function normalizeBaseOrigin(baseUrl: string): string {
  return BaseOriginUrlSchema.parse(baseUrl).replace(/\/+$/, "");
}

/**
 * Builds the canonical Universal Link URL for Flow A QR / mobile web handoff.
 */
export function buildOriginDeepLinkUrl(
  originId: string,
  baseUrl: string = DEFAULT_APP_ORIGIN,
): string {
  const location = getGujaratLocationById(originId.trim());
  if (!location) {
    throw new Error(`Unknown Gujarat location id: ${originId}`);
  }
  return `${normalizeBaseOrigin(baseUrl)}/?origin_id=${encodeURIComponent(location.id)}`;
}

/**
 * Builds the canonical Universal Link URL for Flow B spouse/family household invites.
 */
export function buildHouseholdInviteUrl(
  inviteCode: string,
  baseUrl: string = DEFAULT_APP_ORIGIN,
): string {
  const parsedCode = InviteCodeSchema.parse(inviteCode);
  return `${normalizeBaseOrigin(baseUrl)}/join-household?code=${encodeURIComponent(parsedCode)}`;
}

/**
 * Returns true for anonymous synthetic household IDs emitted by blurred preview responses.
 */
export function isSyntheticPreviewHouseholdId(id: string): boolean {
  return id.startsWith("preview_");
}

const SafeAvatarUrlSchema = z
  .string()
  .trim()
  .max(AVATAR_URL_MAX_LENGTH)
  .url()
  .refine((url) => url.startsWith("https://"), {
    message: "Avatar URL must use https://",
  });

/**
 * Validates that a member avatar URL is a safe HTTPS URL before rendering it in an Image view.
 */
export function isSafeAvatarUrl(url: string | null | undefined): boolean {
  if (typeof url !== "string") {
    return false;
  }
  return SafeAvatarUrlSchema.safeParse(url).success;
}

/**
 * Extracts a validated HTTPS avatar URL (<= 512 chars) from OAuth user_metadata
 * (`avatar_url` or `picture` from Google Sign-In).
 */
export function extractOAuthAvatarUrl(
  userMetadata: Record<string, unknown> | null | undefined,
): string | null {
  if (!userMetadata) {
    return null;
  }
  for (const key of ["avatar_url", "picture"] as const) {
    const raw = userMetadata[key];
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (trimmed.length > 0 && trimmed.length <= 512 && isSafeAvatarUrl(trimmed)) {
        return trimmed;
      }
    }
  }
  return null;
}

const AVATAR_PUBLIC_PATH_PREFIX = "/storage/v1/object/public/avatars/";
const SAFE_AVATAR_FILENAME_REGEX = /^[a-zA-Z0-9_-]{1,128}\.(?:jpg|jpeg|png|webp)$/i;

/**
 * Returns the relative Storage object path (`<userId>/<filename>`) when `avatarUrl`
 * points to an object owned by `userId` in the `avatars` bucket; otherwise returns null.
 */
export function extractOwnedAvatarStoragePath(
  avatarUrl: string | null | undefined,
  userId: string,
): string | null {
  if (!avatarUrl || !userId || !isSafeAvatarUrl(avatarUrl)) {
    return null;
  }
  const trimmed = avatarUrl.trim();
  if (!trimmed.startsWith("https://")) {
    return null;
  }
  try {
    const withoutScheme = trimmed.slice("https://".length);
    const authorityEnd = withoutScheme.search(/[/?#]/);
    if (authorityEnd === -1 || withoutScheme[authorityEnd] !== "/") {
      return null;
    }
    const afterHost = withoutScheme.slice(authorityEnd);
    const cutIdx = afterHost.search(/[?#]/);
    const rawPathname = cutIdx === -1 ? afterHost : afterHost.slice(0, cutIdx);
    const decodedPathname = decodeURIComponent(rawPathname);
    if (!decodedPathname.startsWith(AVATAR_PUBLIC_PATH_PREFIX)) {
      return null;
    }
    const relative = decodedPathname.slice(AVATAR_PUBLIC_PATH_PREFIX.length);
    const segments = relative.split("/");
    if (segments.length !== 2) {
      return null;
    }
    const [ownerSegment, fileSegment] = segments;
    if (!ownerSegment || ownerSegment !== userId || !fileSegment) {
      return null;
    }
    if (!SAFE_AVATAR_FILENAME_REGEX.test(fileSegment)) {
      return null;
    }
    return `${ownerSegment}/${fileSegment}`;
  } catch {
    return null;
  }
}

const TELEMETRY_PHONE_PATTERN =
  /(?:\+?[1-9]\d{0,2}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b|(?:\+?91[\s.-]?)?[6-9]\d{4}[\s.-]?\d{5}\b|\+[1-9]\d{0,2}(?:[\s.-]+\d{2,6}){2,4}\b|\+?[1-9]\d{6,14}/g;
const TELEMETRY_BEARER_PATTERN = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const TELEMETRY_COORD_PATTERN = /-?\d{1,3}\.\d{4,}/g;
const TELEMETRY_SENSITIVE_KEY_PATTERN =
  /(?:^|_)(?:lat|lng|latlng|latitude|longitude|coord|coords|coordinate|coordinates|exact_current_geog|geog|geom|phone|phone_e164|email|authorization|token|password|secret|cookie|api_key|apikey|jwt|session)(?:$|_)/i;

function isSensitiveTelemetryKey(key: string): boolean {
  const normalized = key
    .replace(/\[(?:PHONE_REDACTED|COORD_REDACTED|REDACTED)\]/g, "")
    .replace(/\[([^\][]*)\]/g, (_, inner: string) => (inner ? `_${inner}` : ""))
    .replace(/[.-]/g, "_")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return TELEMETRY_SENSITIVE_KEY_PATTERN.test(normalized);
}

const MAX_TRACKED_SECRETS = 512;
const MAX_TRACKED_SECRET_BYTES = 65536;
const MAX_SCOPED_RETAINED_SECRETS = 2048;
const MAX_SCOPED_RETAINED_BYTES = 262144;

function addTrackedSecret(
  tracker: TelemetryRedactionTracker | undefined,
  secret: string,
  maxSecrets = MAX_TRACKED_SECRETS,
  maxBytes = MAX_TRACKED_SECRET_BYTES,
): boolean {
  if (!tracker || !secret) {
    return false;
  }
  if (tracker.removed.has(secret)) {
    tracker.matched?.add(secret);
    return true;
  }
  if (tracker.collectionOverflowed) {
    return false;
  }
  if (tracker.totalSecretBytes === undefined) {
    let bytes = 0;
    for (const existing of tracker.removed) {
      bytes += existing.length;
    }
    tracker.totalSecretBytes = bytes;
  }
  const preloadedCount = tracker.preloadedSecretCount ?? 0;
  const preloadedBytes = tracker.preloadedSecretBytes ?? 0;
  const newCount = Math.max(0, tracker.removed.size - preloadedCount);
  const newBytes = Math.max(0, tracker.totalSecretBytes - preloadedBytes) + secret.length;
  const nextTotalBytes = tracker.totalSecretBytes + secret.length;
  const aggregateMaxSecrets = Math.max(maxSecrets, MAX_SCOPED_RETAINED_SECRETS);
  const aggregateMaxBytes = Math.max(maxBytes, MAX_SCOPED_RETAINED_BYTES);
  if (
    newCount >= maxSecrets ||
    newBytes > maxBytes ||
    tracker.removed.size >= aggregateMaxSecrets ||
    nextTotalBytes > aggregateMaxBytes
  ) {
    markTrackerOverflow(tracker);
    return false;
  }
  tracker.removed.add(secret);
  tracker.totalSecretBytes = nextTotalBytes;
  tracker.matched?.add(secret);
  return true;
}

function recordCoordMatch(tracker: TelemetryRedactionTracker | undefined, match: string): void {
  if (!tracker) {
    return;
  }
  addTrackedSecret(tracker, match);
  const numeric = Number(match);
  if (Number.isFinite(numeric)) {
    const normalized = String(numeric);
    if (normalized !== match) {
      addTrackedSecret(tracker, normalized);
    }
  }
}

function markTrackerOverflow(tracker: TelemetryRedactionTracker): void {
  tracker.wholeValueRedacted = true;
  tracker.collectionOverflowed = true;
}

function collectPhoneSecrets(input: string, tracker: TelemetryRedactionTracker | undefined): void {
  if (!tracker) {
    return;
  }
  const phoneMatches = input.match(TELEMETRY_PHONE_PATTERN);
  if (!phoneMatches) {
    return;
  }
  for (const match of phoneMatches) {
    const digits = match.replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) {
      addTrackedSecret(tracker, match);
      if (digits !== match) {
        addTrackedSecret(tracker, digits);
      }
    }
  }
}

/**
 * Scrubs Bearer JWTs, phone numbers, and high-precision GPS coordinates from telemetry strings.
 */
export function scrubSensitiveText(input: string, tracker?: TelemetryRedactionTracker): string {
  collectPhoneSecrets(input, tracker);
  return input
    .replace(TELEMETRY_BEARER_PATTERN, (match) => {
      if (tracker) {
        recordRemovedSecret(tracker, match);
      }
      return "Bearer [REDACTED]";
    })
    .replace(TELEMETRY_COORD_PATTERN, (match) => {
      recordCoordMatch(tracker, match);
      return "[COORD_REDACTED]";
    })
    .replace(TELEMETRY_PHONE_PATTERN, (match) => {
      const digits = match.replace(/\D/g, "");
      if (digits.length >= 7 && digits.length <= 15) {
        if (tracker) {
          addTrackedSecret(tracker, match);
          if (digits !== match) {
            addTrackedSecret(tracker, digits);
          }
        }
        return "[PHONE_REDACTED]";
      }
      return match;
    });
}

const CORRELATION_ID_KEY_PATTERN =
  /(?:^|\.)(trace_?id|span_?id|parent_?span_?id|profile_?id|replay_?id|segment[._]?id)$/i;
const VALID_CORRELATION_ID_PATTERN =
  /^[0-9a-f]{16,32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const URL_BEARING_KEY_PATTERN =
  /(?:^|[._-])(url|href|path|endpoint|from|to|query|referer|referrer|origin|location)(?:$|[._-])|(?:Url|Href|Path|Endpoint|Query|Referer|Referrer|Origin|Location)$/;
const EMBEDDED_URL_PATTERN =
  /(?:(?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,63}:\/\/[^\s"'<>]+|(?<=^|[\s"'([{=])\/\/[^\s"'<>]+|(?<=^|[\s"'([{=])(?:\/[^\s"'<>]{0,2048}|[^\s?&=/"'<>([{][^\s?&="'<>]{0,2048})\?[^\s"'<>]+|(?<=^|[\s"'([{=])\?[^\s"'<>]+|(?<=^|[\s"'([{=])(?:\/[^\s"'<>]{0,2048}|[^\s?&=/"'<>([{][^\s?&="'<>#]{0,2048})#[^\s"'<>]+|(?<=^|[\s"'([{=])#[^\s"'<>]*=[^\s"'<>]*|(?<=^|[\s"'([{=])\/[^\s"'<>]{1,2048}|(?<=^|[\s"'([{=])(?:[^\s?&=/"'<>([{]+\/)+[^\s"'<>/]*(?:%[0-9a-fA-F]{2}|;)[^\s"'<>]*)/gi;

type TelemetryRedactionTracker = {
  removed: Set<string>;
  wholeValueRedacted: boolean;
  collectionOverflowed?: boolean;
  totalSecretBytes?: number;
  preloadedSecretCount?: number;
  preloadedSecretBytes?: number;
  matched?: Set<string>;
};

function createRedactionTracker(): TelemetryRedactionTracker {
  return { removed: new Set<string>(), wholeValueRedacted: false };
}

function resolveSharedTracker(
  sharedTracker?: TelemetryRedactionTracker,
): TelemetryRedactionTracker {
  if (
    sharedTracker &&
    typeof sharedTracker === "object" &&
    sharedTracker.removed instanceof Set &&
    typeof sharedTracker.wholeValueRedacted === "boolean"
  ) {
    return sharedTracker;
  }
  return createRedactionTracker();
}

function safeDecodeComponent(value: string, plusAsSpace = false): string {
  const normalized = plusAsSpace ? value.replace(/\+/g, " ") : value;
  try {
    return decodeURIComponent(normalized);
  } catch {
    return normalized.replace(/(?:%[0-9a-fA-F]{2})+|%[^0-9a-fA-F]{0,2}/g, (seq) => {
      try {
        return decodeURIComponent(seq);
      } catch {
        return "[REDACTED]";
      }
    });
  }
}

function sanitizeFragment(rawHash: string, depth = 0, tracker?: TelemetryRedactionTracker): string {
  if (!rawHash) {
    return "";
  }
  const queryIdx = rawHash.indexOf("?");
  const eqIdx = rawHash.indexOf("=");
  if (queryIdx !== -1 && (eqIdx === -1 || queryIdx < eqIdx)) {
    const hashPath = scrubTelemetryTextWithRemoved(
      safeDecodeComponent(rawHash.slice(0, queryIdx)),
      depth + 1,
      tracker,
    ).text;
    const hashQuery = sanitizeQuerySegment(rawHash.slice(queryIdx + 1), depth + 1, tracker);
    return `#${hashPath}${hashQuery ? `?${hashQuery}` : ""}`;
  }
  if (eqIdx !== -1 && !/\s/.test(rawHash.slice(0, eqIdx))) {
    return `#${sanitizeQuerySegment(rawHash, depth + 1, tracker)}`;
  }
  return `#${scrubTelemetryTextWithRemoved(safeDecodeComponent(rawHash), depth + 1, tracker).text}`;
}

function scrubInlineJsonObjects(
  input: string,
  depth = 0,
  tracker?: TelemetryRedactionTracker,
): string {
  const activeTracker = tracker ?? createRedactionTracker();
  const parts: Array<{ text: string; jsonValue?: unknown }> = [];
  let plain = "";
  let i = 0;
  let totalScanned = 0;
  const maxTotalScan = 32768;
  while (i < input.length) {
    if (input[i] !== "{" || !isJsonShapedString(input.slice(i, Math.min(input.length, i + 64)))) {
      plain += input[i];
      i++;
      continue;
    }
    if (totalScanned >= maxTotalScan) {
      markTrackerOverflow(activeTracker);
      plain += "[REDACTED]";
      break;
    }
    let braceDepth = 0;
    let quoteChar: '"' | "'" | null = null;
    let escaped = false;
    let end = -1;
    const limit = Math.min(input.length, i + 8192);
    for (let j = i; j < limit && totalScanned < maxTotalScan; j++) {
      totalScanned++;
      const ch = input[j]!;
      if (quoteChar !== null) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quoteChar) {
          quoteChar = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quoteChar = ch;
      } else if (ch === "{") {
        braceDepth++;
      } else if (ch === "}") {
        braceDepth--;
        if (braceDepth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end !== -1) {
      const candidate = input.slice(i, end + 1);
      if (isJsonShapedString(candidate) && candidate.includes(":")) {
        if (plain) {
          parts.push({ text: plain });
          plain = "";
        }
        if (depth >= 2) {
          markTrackerOverflow(activeTracker);
          parts.push({ text: "[REDACTED]" });
        } else {
          try {
            const parsed: unknown = JSON.parse(candidate);
            const sanitized = sanitizeTelemetryContext(parsed, undefined, 0, activeTracker);
            parts.push({ text: "", jsonValue: sanitized });
          } catch {
            markTrackerOverflow(activeTracker);
            parts.push({ text: "[REDACTED]" });
          }
        }
        i = end + 1;
        continue;
      }
    } else if (isJsonShapedString(input.slice(i))) {
      markTrackerOverflow(activeTracker);
      plain += "[REDACTED]";
      break;
    }
    plain += input[i];
    i++;
  }
  if (plain) {
    parts.push({ text: plain });
  }
  return parts
    .map((part) => {
      if (part.jsonValue !== undefined) {
        const finalized =
          activeTracker.removed.size > 0
            ? redactCorrelatedValue(
                part.jsonValue,
                activeTracker.removed,
                0,
                undefined,
                activeTracker.matched,
              )
            : part.jsonValue;
        return JSON.stringify(finalized);
      }
      return part.text;
    })
    .join("");
}

function recordRemovedSecret(
  tracker: TelemetryRedactionTracker,
  raw: string,
  isAuthSchemeValue = false,
  depth = 0,
): void {
  if (depth >= 8) {
    markTrackerOverflow(tracker);
    return;
  }
  if (
    !raw ||
    raw === "[REDACTED]" ||
    raw === "%5BREDACTED%5D" ||
    raw === "[PHONE_REDACTED]" ||
    raw === "[COORD_REDACTED]" ||
    raw === "[TRUNCATED]"
  ) {
    return;
  }
  addTrackedSecret(tracker, raw);
  const trimmedCoord = raw.trim();
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmedCoord)) {
    recordCoordMatch(tracker, trimmedCoord);
  }
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 7 && digits.length <= 15 && digits !== raw && /^[+\d().\s-]+$/.test(raw)) {
    addTrackedSecret(tracker, digits);
  }
  const schemePattern = isAuthSchemeValue
    ? /^([A-Za-z0-9_-]+)\s+(.+)$/i
    : /^(Basic|Bearer|Digest|Token|ApiKey|Negotiate|DPoP|HOBA|Mutual)\s+(.+)$/i;
  const schemeInner = schemePattern.exec(raw);
  if (schemeInner?.[2]) {
    recordRemovedSecret(tracker, schemeInner[2], false, depth + 1);
    if (isAuthSchemeValue || schemeInner[1]?.toLowerCase() === "digest") {
      const authParamRegex =
        /[A-Za-z0-9_.-]+[ \t]*=[ \t]*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"'&,;)}\]]+)/g;
      let paramMatch: RegExpExecArray | null;
      while ((paramMatch = authParamRegex.exec(schemeInner[2])) !== null) {
        if (paramMatch[1]) {
          recordRemovedSecret(tracker, paramMatch[1], false, depth + 1);
        }
      }
    }
  }
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    let unquoted = raw.slice(1, -1).replace(/\\(["'\\])/g, "$1");
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "string") {
        unquoted = parsed;
      }
    } catch {
      // Fall back to basic unescaping for malformed double-quoted strings
    }
    recordRemovedSecret(tracker, unquoted, isAuthSchemeValue, depth + 1);
  } else if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    recordRemovedSecret(
      tracker,
      raw.slice(1, -1).replace(/\\(["'\\])/g, "$1"),
      isAuthSchemeValue,
      depth + 1,
    );
  } else if (raw.startsWith('"') || raw.startsWith("'")) {
    tracker.wholeValueRedacted = true;
    recordRemovedSecret(tracker, raw.slice(1), isAuthSchemeValue, depth + 1);
  }
}

function scrubSensitiveStructuredAssignments(
  input: string,
  tracker: TelemetryRedactionTracker,
): string {
  if (
    (!input.includes("=") && !input.includes(":")) ||
    (!input.includes("{") && !input.includes("["))
  ) {
    return input;
  }
  const assignStartRegex =
    /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]+(?:\[[^\][\s]{0,64}\])*)[ \t]*([:=])[ \t]*([{[])/g;
  let result = "";
  let lastCopy = 0;
  let totalScanned = 0;
  const maxTotalScan = 32768;
  let match: RegExpExecArray | null;
  while ((match = assignStartRegex.exec(input)) !== null) {
    const key = match[1]!;
    const sep = match[2]!;
    const openCh = match[3]!;
    if (!isSensitiveTelemetryKey(key)) {
      continue;
    }
    const braceStart = match.index + match[0].length - 1;
    const closeCh = openCh === "{" ? "}" : "]";
    if (totalScanned >= maxTotalScan) {
      markTrackerOverflow(tracker);
      result +=
        input.slice(lastCopy, match.index) +
        (sep === "=" ? `${key}=[REDACTED]` : `${key}: [REDACTED]`);
      lastCopy = input.length;
      break;
    }
    let depth = 0;
    let quoteChar: '"' | "'" | null = null;
    let escaped = false;
    let end = -1;
    const limit = Math.min(input.length, braceStart + 8192);
    for (let j = braceStart; j < limit && totalScanned < maxTotalScan; j++) {
      totalScanned++;
      const ch = input[j]!;
      if (quoteChar !== null) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quoteChar) {
          quoteChar = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quoteChar = ch;
      } else if (ch === openCh) {
        depth++;
      } else if (ch === closeCh) {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end !== -1) {
      const structured = input.slice(braceStart, end + 1);
      if (
        structured === "[REDACTED]" ||
        structured === "[PHONE_REDACTED]" ||
        structured === "[COORD_REDACTED]" ||
        /^\[object [A-Za-z0-9_]+\]$/.test(structured)
      ) {
        result += input.slice(lastCopy, end + 1);
        lastCopy = end + 1;
        assignStartRegex.lastIndex = end + 1;
        continue;
      }
      result +=
        input.slice(lastCopy, match.index) +
        (sep === "=" ? `${key}=[REDACTED]` : `${key}: [REDACTED]`);
      try {
        const parsed: unknown = JSON.parse(structured);
        collectSensitiveScalars(parsed, tracker);
      } catch {
        markTrackerOverflow(tracker);
      }
      lastCopy = end + 1;
      assignStartRegex.lastIndex = end + 1;
    } else {
      result +=
        input.slice(lastCopy, match.index) +
        (sep === "=" ? `${key}=[REDACTED]` : `${key}: [REDACTED]`);
      markTrackerOverflow(tracker);
      lastCopy = input.length;
      break;
    }
  }
  return result + input.slice(lastCopy);
}

function replaceRepeatedSecrets(
  text: string,
  removed: Set<string>,
  skipFormattedPatterns = false,
  matchedOut?: Set<string>,
): string {
  if (removed.size === 0) {
    return text;
  }
  if (!skipFormattedPatterns && text.length < 4 && removed.has(text)) {
    matchedOut?.add(text);
    return "[REDACTED]";
  }
  let result = text;
  const candidates = Array.from(removed)
    .filter((s) => {
      if (s.length < 4 || !result.includes(s)) {
        return false;
      }
      if (
        skipFormattedPatterns &&
        (/^(?:Basic|Bearer|Digest|Token|ApiKey|Negotiate|DPoP|HOBA|Mutual)(?:\s+|$)/i.test(s) ||
          isSensitiveTelemetryKey(s) ||
          /^-?\d{1,3}\.\d{4,}$/.test(s) ||
          /^\+?[0-9().\s-]{7,20}$/.test(s))
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.length - a.length);
  for (const secret of candidates) {
    const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const repeatedRegex = new RegExp(
      `(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-]${skipFormattedPatterns ? "|[\"']?[ \\t]*[:=]" : ""})`,
      "g",
    );
    const next = result.replace(repeatedRegex, "[REDACTED]");
    if (next !== result) {
      matchedOut?.add(secret);
      result = next;
    }
  }
  return result;
}

function isAuthorizationHeaderKey(key: string): boolean {
  const baseKey = key.trim().replace(/\[[^\][\s]{0,64}\]$/g, "");
  const normalized = baseKey
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/-/g, "_");
  return /(?:^|[._])(?:proxy_)?authorization$/.test(normalized);
}

function normalizeCookieHeaderKind(key: string): "cookie" | "set-cookie" | null {
  const baseKey = key.trim().replace(/\[[^\][\s]{0,64}\]$/g, "");
  const normalized = baseKey
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/-/g, "_");
  if (/(?:^|[._])set_cookies?$/.test(normalized)) {
    return "set-cookie";
  }
  if (/(?:^|[._])cookies?$/.test(normalized)) {
    return "cookie";
  }
  return null;
}

function collectCookieValuesFromHeader(
  tracker: TelemetryRedactionTracker,
  isSetCookie: boolean,
  rawHeaderValue: string,
): void {
  const segments = isSetCookie ? [rawHeaderValue.split(";")[0] ?? ""] : rawHeaderValue.split(";");
  for (const part of segments) {
    const eqIdx = part.indexOf("=");
    if (eqIdx !== -1) {
      const cookieVal = part.slice(eqIdx + 1).trim();
      if (cookieVal) {
        recordRemovedSecret(tracker, cookieVal);
      }
    }
  }
}

function scrubTelemetryTextWithRemoved(
  input: string,
  depth = 0,
  tracker: TelemetryRedactionTracker = createRedactionTracker(),
): { text: string; removed: Set<string>; wholeValueRedacted: boolean } {
  const scrubbedJson =
    depth >= 2
      ? isJsonShapedString(input.trim())
        ? (() => {
            markTrackerOverflow(tracker);
            return "[REDACTED]";
          })()
        : null
      : scrubSerializedJsonIfApplicable(input, tracker);
  if (scrubbedJson !== null) {
    return {
      text:
        depth === 0 && tracker.removed.size > 0
          ? replaceRepeatedSecrets(scrubbedJson, tracker.removed, false, tracker.matched)
          : scrubbedJson,
      removed: tracker.removed,
      wholeValueRedacted: tracker.wholeValueRedacted,
    };
  }
  if (depth === 0 && tracker.removed.size > 0 && !tracker.collectionOverflowed) {
    const originalResult = runScrubTelemetryTextBody(input, depth, tracker);
    if (tracker.collectionOverflowed) {
      return originalResult;
    }
    const preReplaced = replaceRepeatedSecrets(input, tracker.removed, true, tracker.matched);
    if (preReplaced !== input) {
      return runScrubTelemetryTextBody(preReplaced, depth, tracker);
    }
    return originalResult;
  }
  return runScrubTelemetryTextBody(input, depth, tracker);
}

function runScrubTelemetryTextBody(
  effectiveInput: string,
  depth: number,
  tracker: TelemetryRedactionTracker,
): { text: string; removed: Set<string>; wholeValueRedacted: boolean } {
  const withScrubbedInlineJson = scrubInlineJsonObjects(effectiveInput, depth, tracker);
  const withScrubbedUrls = withScrubbedInlineJson.replace(/\S+/g, (token) => {
    if (
      !token.includes("?") &&
      !token.includes("#") &&
      !token.includes("//") &&
      !token.startsWith("/") &&
      !(token.includes("/") && (token.includes("%") || token.includes(";")))
    ) {
      return token;
    }
    return token.replace(EMBEDDED_URL_PATTERN, (match) => {
      let openParen = 0;
      let closeParen = 0;
      let openBracket = 0;
      let closeBracket = 0;
      let openBrace = 0;
      let closeBrace = 0;
      for (let idx = 0; idx < match.length; idx++) {
        const ch = match[idx];
        if (ch === "(") openParen++;
        else if (ch === ")") closeParen++;
        else if (ch === "[") openBracket++;
        else if (ch === "]") closeBracket++;
        else if (ch === "{") openBrace++;
        else if (ch === "}") closeBrace++;
      }
      let endIdx = match.length;
      while (endIdx > 0) {
        const lastCh = match[endIdx - 1]!;
        if (lastCh === ")" && closeParen > openParen) {
          closeParen--;
          endIdx--;
          continue;
        }
        if (lastCh === "]" && closeBracket > openBracket) {
          closeBracket--;
          endIdx--;
          continue;
        }
        if (lastCh === "}" && closeBrace > openBrace) {
          closeBrace--;
          endIdx--;
          continue;
        }
        if (
          lastCh === "." ||
          lastCh === "," ||
          lastCh === ";" ||
          lastCh === ":" ||
          lastCh === "!" ||
          lastCh === "?"
        ) {
          endIdx--;
          continue;
        }
        break;
      }
      const urlMatch = match.slice(0, endIdx);
      const trailing = match.slice(endIdx);
      if (depth >= 2) {
        markTrackerOverflow(tracker);
        return `[REDACTED]${trailing}`;
      }
      return `${scrubUrlOrQueryString(urlMatch, depth + 1, tracker)}${trailing}`;
    });
  });
  const withScrubbedStructured = scrubSensitiveStructuredAssignments(withScrubbedUrls, tracker);
  const cookieHeaderRegex =
    /(?<![A-Za-z0-9_.-])(["']?)([A-Za-z0-9_.-]*cookie[A-Za-z0-9_.-]*(?:\[[^\][\s]{0,64}\])*)\1[ \t]*([:=])[ \t]*([^\r\n]+)/gi;
  const withScrubbedCookies = /cookie/i.test(withScrubbedStructured)
    ? withScrubbedStructured.replace(
        cookieHeaderRegex,
        (match, quote: string, k: string, sep: string, v: string) => {
          const cookieKind = normalizeCookieHeaderKind(k);
          if (!cookieKind) {
            return match;
          }
          if (
            v === "[REDACTED]" ||
            v === "%5BREDACTED%5D" ||
            v === "[PHONE_REDACTED]" ||
            v === "[COORD_REDACTED]"
          ) {
            return match;
          }
          recordRemovedSecret(tracker, v);
          collectCookieValuesFromHeader(tracker, cookieKind === "set-cookie", v);
          const quotedKey = `${quote}${k}${quote}`;
          return sep === "=" ? `${quotedKey}=[REDACTED]` : `${quotedKey}: [REDACTED]`;
        },
      )
    : withScrubbedStructured;
  const quotedOrUnterminated = `"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|"[^\\n]*$|'[^\\n]*$`;
  const authParamValue = `(?:${quotedOrUnterminated}|[^\\s"'&,;)}\\]]+)`;
  const authParamsPattern =
    `[A-Za-z0-9_-]+[ \\t]+[A-Za-z0-9_.-]+[ \\t]*=[ \\t]*${authParamValue}` +
    `(?:[ \\t]*,[ \\t]*[A-Za-z0-9_.-]+[ \\t]*=[ \\t]*${authParamValue})*`;
  const unquotedValue =
    `(?:\\[REDACTED\\]|\\[PHONE_REDACTED\\]|\\[COORD_REDACTED\\]|[^\\s"'&,;)}\\]]])+`
      .split("]]])+")
      .join("]])+");
  const valuePattern =
    `(?:\\[REDACTED\\]|%5BREDACTED%5D|\\[PHONE_REDACTED\\]|\\[COORD_REDACTED\\]|` +
    `(?:Basic|Bearer|Digest|Token|ApiKey|Negotiate|DPoP|HOBA|Mutual)[ \\t]+(?:${quotedOrUnterminated}|${unquotedValue})|` +
    `${quotedOrUnterminated}|${unquotedValue})`;
  const keyPattern = `[A-Za-z0-9_.-]+(?:\\[[^\\]\\[\\s]{0,64}\\])*`;
  const authHeaderRegex = new RegExp(
    `(?<![A-Za-z0-9_.-])(["']?)(${keyPattern})\\1[ \\t]*([:=])[ \\t]*` +
      `(\\[REDACTED\\]|%5BREDACTED%5D|\\[PHONE_REDACTED\\]|\\[COORD_REDACTED\\]|${authParamsPattern}|${quotedOrUnterminated}|[A-Za-z0-9_-]+[ \\t]+(?:${quotedOrUnterminated}|${unquotedValue})|${unquotedValue})`,
    "gi",
  );
  const keyEqualsRegex = new RegExp(
    `(?<![A-Za-z0-9_.-])(["']?)(${keyPattern})\\1[ \\t]*=[ \\t]*(${valuePattern})`,
    "gi",
  );
  const keyColonRegex = new RegExp(
    `(?<![A-Za-z0-9_.-])(["']?)(${keyPattern})\\1[ \\t]*:[ \\t]*(?!${keyPattern}[ \\t]*:(?:\\s|$))(${valuePattern})`,
    "gi",
  );
  const withScrubbedAuth = /authorization/i.test(withScrubbedCookies)
    ? withScrubbedCookies.replace(
        authHeaderRegex,
        (match, quote: string, k: string, sep: string, v: string) => {
          if (!isAuthorizationHeaderKey(k)) {
            return match;
          }
          if (
            v !== "[REDACTED]" &&
            v !== "%5BREDACTED%5D" &&
            v !== "[PHONE_REDACTED]" &&
            v !== "[COORD_REDACTED]"
          ) {
            recordRemovedSecret(tracker, v, true);
            const quotedKey = `${quote}${k}${quote}`;
            return sep === "=" ? `${quotedKey}=[REDACTED]` : `${quotedKey}: [REDACTED]`;
          }
          return match;
        },
      )
    : withScrubbedCookies;
  const withScrubbedEquals = withScrubbedAuth.includes("=")
    ? withScrubbedAuth.replace(keyEqualsRegex, (match, quote: string, k: string, v: string) => {
        const quotedKey = `${quote}${k}${quote}`;
        if (
          v === "[REDACTED]" ||
          v === "%5BREDACTED%5D" ||
          v === "[PHONE_REDACTED]" ||
          v === "[COORD_REDACTED]"
        ) {
          return isSensitiveTelemetryKey(k) ? `${quotedKey}=${v}` : match;
        }
        if (isSensitiveTelemetryKey(k)) {
          recordRemovedSecret(tracker, v);
          return `${quotedKey}=[REDACTED]`;
        }
        if (!isUrlLikeString(v) && (v.includes("=") || v.includes(":"))) {
          if (depth >= 2) {
            recordRemovedSecret(tracker, v);
            markTrackerOverflow(tracker);
            return `${quotedKey}=[REDACTED]`;
          }
          return `${quotedKey}=${scrubTelemetryTextWithRemoved(v, depth + 1, tracker).text}`;
        }
        return match;
      })
    : withScrubbedAuth;
  const isAlreadyRedactedToken = (val: string): boolean => {
    const inner =
      (val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))
        ? val.slice(1, -1)
        : val;
    return (
      inner === "[REDACTED]" ||
      inner === "%5BREDACTED%5D" ||
      inner === "[PHONE_REDACTED]" ||
      inner === "[COORD_REDACTED]"
    );
  };
  const withScrubbedKeyValues = withScrubbedEquals.includes(":")
    ? withScrubbedEquals.replace(keyColonRegex, (match, quote: string, k: string, v: string) => {
        const quotedKey = `${quote}${k}${quote}`;
        if (
          isAlreadyRedactedToken(v) ||
          (!quote && /^[a-z][a-z0-9+.-]*$/i.test(k) && v.startsWith("//"))
        ) {
          return match;
        }
        if (isSensitiveTelemetryKey(k)) {
          recordRemovedSecret(tracker, v);
          return `${quotedKey}: [REDACTED]`;
        }
        if (
          !isUrlLikeString(v) &&
          !/^\d+$/.test(k) &&
          /[A-Za-z_.-][A-Za-z0-9_.-]*[ \t]*:[ \t]*\S/.test(v)
        ) {
          if (depth >= 2) {
            recordRemovedSecret(tracker, v);
            markTrackerOverflow(tracker);
            return `${quotedKey}: [REDACTED]`;
          }
          return `${quotedKey}: ${scrubTelemetryTextWithRemoved(v, depth + 1, tracker).text}`;
        }
        return match;
      })
    : withScrubbedEquals;

  collectPhoneSecrets(withScrubbedKeyValues, tracker);
  let finalText = withScrubbedKeyValues
    .replace(TELEMETRY_BEARER_PATTERN, (match) => {
      recordRemovedSecret(tracker, match);
      return "Bearer [REDACTED]";
    })
    .replace(TELEMETRY_COORD_PATTERN, (match) => {
      recordCoordMatch(tracker, match);
      return "[COORD_REDACTED]";
    })
    .replace(TELEMETRY_PHONE_PATTERN, (match) => {
      const digits = match.replace(/\D/g, "");
      if (digits.length >= 7 && digits.length <= 15) {
        addTrackedSecret(tracker, match);
        if (digits !== match) {
          addTrackedSecret(tracker, digits);
        }
        return "[PHONE_REDACTED]";
      }
      return match;
    });

  if (depth === 0 && tracker.removed.size > 0 && !tracker.collectionOverflowed) {
    finalText = replaceRepeatedSecrets(finalText, tracker.removed, false, tracker.matched);
  }

  return {
    text: finalText,
    removed: tracker.removed,
    wholeValueRedacted: tracker.wholeValueRedacted,
  };
}

/**
 * Scrubs embedded URLs and sensitive tokens, phone numbers, and coordinates from telemetry messages.
 */
export function scrubTelemetryTextWithUrls(input: string, depth = 0): string {
  const tracker = createRedactionTracker();
  const firstPass = scrubTelemetryTextWithRemoved(input, depth, tracker);
  if (tracker.collectionOverflowed) {
    return "[REDACTED]";
  }
  if (tracker.removed.size === 0 && !tracker.wholeValueRedacted) {
    return firstPass.text;
  }
  const secondPass = scrubTelemetryTextWithRemoved(input, depth, tracker);
  return tracker.collectionOverflowed ? "[REDACTED]" : secondPass.text;
}

function safeEncodeComponent(value: string): string {
  const safeUnicode = value.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "\uFFFD",
  );
  try {
    return encodeURIComponent(safeUnicode);
  } catch {
    return "[REDACTED]";
  }
}

function isUrlLikeString(value: string): boolean {
  const slashIdx = value.indexOf("/");
  return (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ||
    value.startsWith("/") ||
    /^[^\s?&=]+(?:\?\S*|#\S*)/.test(value) ||
    (slashIdx > 0 &&
      slashIdx < value.length - 1 &&
      !/[\s"'<>]/.test(value) &&
      !value.slice(0, slashIdx).includes("="))
  );
}

function sanitizeQuerySegment(
  rawQuery: string,
  depth = 0,
  tracker?: TelemetryRedactionTracker,
): string {
  if (!rawQuery) {
    return "";
  }
  return rawQuery
    .split("&")
    .map((part) => {
      if (!part) {
        return "";
      }
      const eqIdx = part.indexOf("=");
      if (eqIdx === -1) {
        return safeEncodeComponent(
          scrubTelemetryTextWithRemoved(safeDecodeComponent(part, true), depth + 1, tracker).text,
        );
      }
      const rawKey = part.slice(0, eqIdx);
      const rawVal = part.slice(eqIdx + 1);
      const decodedKey = safeDecodeComponent(rawKey, true);
      const decodedVal = safeDecodeComponent(rawVal, true);
      let safeVal: string;
      const trimmedVal = decodedVal.trim();
      const looksLikeJson = isJsonShapedString(trimmedVal);
      if (isSensitiveTelemetryKey(decodedKey)) {
        if (tracker) {
          const isAuthKey = isAuthorizationHeaderKey(decodedKey);
          recordRemovedSecret(tracker, rawVal, isAuthKey);
          collectSensitiveScalars(decodedVal, tracker, 0, isAuthKey);
        }
        safeVal = "[REDACTED]";
      } else if (looksLikeJson) {
        if (depth >= 2) {
          if (tracker) {
            recordRemovedSecret(tracker, decodedVal);
            markTrackerOverflow(tracker);
          }
          safeVal = "[REDACTED]";
        } else {
          safeVal = scrubSerializedJsonIfApplicable(decodedVal, tracker) ?? "[REDACTED]";
        }
      } else if (isUrlLikeString(decodedVal)) {
        if (depth >= 2) {
          if (tracker) {
            recordRemovedSecret(tracker, decodedVal);
            markTrackerOverflow(tracker);
          }
          safeVal = "[REDACTED]";
        } else {
          safeVal = scrubUrlOrQueryString(decodedVal, depth + 1, tracker);
        }
      } else if (isFormEncodedBody(decodedVal)) {
        if (depth >= 2) {
          if (tracker) {
            recordRemovedSecret(tracker, decodedVal);
            markTrackerOverflow(tracker);
          }
          safeVal = "[REDACTED]";
        } else {
          safeVal = sanitizeQuerySegment(decodedVal, depth + 1, tracker);
        }
      } else {
        safeVal = scrubTelemetryTextWithRemoved(decodedVal, depth + 1, tracker).text;
      }
      return `${safeEncodeComponent(scrubSensitiveText(decodedKey, tracker))}=${safeEncodeComponent(safeVal)}`;
    })
    .join("&");
}

function sanitizePathSegments(rawPath: string, tracker?: TelemetryRedactionTracker): string {
  return rawPath
    .split("/")
    .map((segment) => {
      if (!segment) {
        return segment;
      }
      const decoded = safeDecodeComponent(segment);
      const scrubbed = scrubTelemetryTextWithRemoved(decoded, 1, tracker).text;
      return scrubbed === decoded ? segment : safeEncodeComponent(scrubbed);
    })
    .join("/");
}

function redactPathSegmentsByTracker(
  encodedPath: string,
  removed: Set<string>,
  matchedOut?: Set<string>,
): string {
  if (!encodedPath || removed.size === 0) {
    return encodedPath;
  }
  return encodedPath
    .split("/")
    .map((segment) => {
      if (!segment) {
        return segment;
      }
      const decoded = safeDecodeComponent(segment);
      const redacted = redactCorrelatedValue(decoded, removed, 0, undefined, matchedOut) as string;
      return redacted === decoded ? segment : safeEncodeComponent(redacted);
    })
    .join("/");
}

function redactPlainFragmentByTracker(
  encodedFragment: string,
  removed: Set<string>,
  matchedOut?: Set<string>,
): string {
  if (!encodedFragment || !encodedFragment.startsWith("#") || removed.size === 0) {
    return encodedFragment;
  }
  const decoded = safeDecodeComponent(encodedFragment.slice(1));
  const redacted = redactCorrelatedValue(decoded, removed, 0, undefined, matchedOut) as string;
  return redacted === decoded ? encodedFragment : `#${safeEncodeComponent(redacted)}`;
}

function redactQueryParametersByTracker(
  encodedQuery: string,
  removed: Set<string>,
  matchedOut?: Set<string>,
): string {
  if (!encodedQuery || removed.size === 0) {
    return encodedQuery;
  }
  return encodedQuery
    .split("&")
    .map((part) => {
      const eqIdx = part.indexOf("=");
      if (eqIdx === -1) {
        const decoded = safeDecodeComponent(part, true);
        const redacted = redactCorrelatedValue(
          decoded,
          removed,
          0,
          undefined,
          matchedOut,
        ) as string;
        return redacted === decoded ? part : safeEncodeComponent(redacted);
      }
      const rawKey = part.slice(0, eqIdx);
      const rawVal = part.slice(eqIdx + 1);
      const decodedKey = safeDecodeComponent(rawKey, true);
      const decodedVal = safeDecodeComponent(rawVal, true);
      const redactedKey = redactCorrelatedValue(
        decodedKey,
        removed,
        0,
        undefined,
        matchedOut,
      ) as string;
      const redactedVal = redactCorrelatedValue(
        decodedVal,
        removed,
        0,
        undefined,
        matchedOut,
      ) as string;
      if (redactedKey === decodedKey && redactedVal === decodedVal) {
        return part;
      }
      const nextKey = redactedKey === decodedKey ? rawKey : safeEncodeComponent(redactedKey);
      const nextVal = redactedVal === decodedVal ? rawVal : safeEncodeComponent(redactedVal);
      return `${nextKey}=${nextVal}`;
    })
    .join("&");
}

/**
 * Scrubs sensitive query parameters and encoded coordinates/phones/tokens from URLs or query strings.
 */
export function scrubUrlOrQueryString(
  input: string,
  depth = 0,
  tracker?: TelemetryRedactionTracker,
): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return input;
  }
  const activeTracker = tracker ?? createRedactionTracker();
  const result = runScrubUrlOrQueryStringBody(input, trimmed, depth, activeTracker);
  return activeTracker.collectionOverflowed ? "[REDACTED]" : result;
}

function runScrubUrlOrQueryStringBody(
  input: string,
  trimmed: string,
  depth: number,
  activeTracker: TelemetryRedactionTracker,
): string {
  const httpMethodMatch = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)$/i.exec(trimmed);
  if (httpMethodMatch) {
    const [, method, target] = httpMethodMatch;
    return `${method} ${scrubUrlOrQueryString(target!, depth, activeTracker)}`;
  }

  if (trimmed.startsWith("#")) {
    const safeFrag = sanitizeFragment(trimmed.slice(1), depth, activeTracker);
    if (activeTracker.removed.size > 0) {
      if (safeFrag.includes("=")) {
        const qIdx = safeFrag.indexOf("?");
        if (qIdx !== -1) {
          const prefix = redactPathSegmentsByTracker(
            safeFrag.slice(0, qIdx),
            activeTracker.removed,
            activeTracker.matched,
          );
          return `${prefix}?${redactQueryParametersByTracker(safeFrag.slice(qIdx + 1), activeTracker.removed, activeTracker.matched)}`;
        }
        return `#${redactQueryParametersByTracker(safeFrag.slice(1), activeTracker.removed, activeTracker.matched)}`;
      }
      return redactPlainFragmentByTracker(safeFrag, activeTracker.removed, activeTracker.matched);
    }
    return safeFrag;
  }

  if (isUrlLikeString(trimmed)) {
    const hashIdx = trimmed.indexOf("#");
    const withoutHash = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
    const rawHash = hashIdx === -1 ? "" : trimmed.slice(hashIdx + 1);
    const queryIdx = withoutHash.indexOf("?");
    const basePart = queryIdx === -1 ? withoutHash : withoutHash.slice(0, queryIdx);
    const rawQuery = queryIdx === -1 ? "" : withoutHash.slice(queryIdx + 1);

    let baseScheme = "";
    let safeAuthority = "";
    let safePathPart = "";
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(basePart) || basePart.startsWith("//")) {
      const schemeEnd = basePart.startsWith("//") ? 2 : basePart.indexOf("://") + 3;
      baseScheme = basePart.slice(0, schemeEnd);
      const pathStart = basePart.indexOf("/", schemeEnd);
      const rawAuthority =
        pathStart === -1 ? basePart.slice(schemeEnd) : basePart.slice(schemeEnd, pathStart);
      const atIdx = rawAuthority.lastIndexOf("@");
      if (atIdx !== -1) {
        const userInfo = rawAuthority.slice(0, atIdx);
        recordRemovedSecret(activeTracker, userInfo);
        const colonIdx = userInfo.indexOf(":");
        const rawUsername = colonIdx === -1 ? userInfo : userInfo.slice(0, colonIdx);
        recordRemovedSecret(activeTracker, rawUsername);
        const decodedUsername = safeDecodeComponent(rawUsername);
        if (decodedUsername !== rawUsername) {
          recordRemovedSecret(activeTracker, decodedUsername);
        }
        if (colonIdx !== -1) {
          const rawPassword = userInfo.slice(colonIdx + 1);
          recordRemovedSecret(activeTracker, rawPassword);
          const decodedPassword = safeDecodeComponent(rawPassword);
          if (decodedPassword !== rawPassword) {
            recordRemovedSecret(activeTracker, decodedPassword);
          }
        }
      }
      const rawHostPort = atIdx === -1 ? rawAuthority : rawAuthority.slice(atIdx + 1);
      const portColonIdx = rawHostPort.lastIndexOf(":");
      const hasPort = portColonIdx !== -1 && /^\d+$/.test(rawHostPort.slice(portColonIdx + 1));
      const rawHost = hasPort ? rawHostPort.slice(0, portColonIdx) : rawHostPort;
      const portSuffix = hasPort ? rawHostPort.slice(portColonIdx) : "";
      const decodedHost = safeDecodeComponent(rawHost);
      const scrubbedHost = scrubSensitiveText(decodedHost, activeTracker);
      safeAuthority = `${scrubbedHost}${portSuffix}`;
      safePathPart =
        pathStart === -1 ? "" : sanitizePathSegments(basePart.slice(pathStart), activeTracker);
    } else {
      safePathPart = sanitizePathSegments(basePart, activeTracker);
    }

    let safeQuery = rawQuery ? `?${sanitizeQuerySegment(rawQuery, depth, activeTracker)}` : "";
    let safeHash = sanitizeFragment(rawHash, depth, activeTracker);
    if (activeTracker.removed.size > 0) {
      if (safeAuthority) {
        safeAuthority = redactCorrelatedValue(
          safeAuthority,
          activeTracker.removed,
          0,
          undefined,
          activeTracker.matched,
        ) as string;
      }
      safePathPart = redactPathSegmentsByTracker(
        safePathPart,
        activeTracker.removed,
        activeTracker.matched,
      );
      if (safeQuery) {
        safeQuery = `?${redactQueryParametersByTracker(safeQuery.slice(1), activeTracker.removed, activeTracker.matched)}`;
      }
      if (safeHash.includes("=")) {
        const hqIdx = safeHash.indexOf("?");
        if (hqIdx !== -1) {
          const hashPrefix = redactPathSegmentsByTracker(
            safeHash.slice(0, hqIdx),
            activeTracker.removed,
            activeTracker.matched,
          );
          safeHash = `${hashPrefix}?${redactQueryParametersByTracker(safeHash.slice(hqIdx + 1), activeTracker.removed, activeTracker.matched)}`;
        } else if (!/\s/.test(safeHash.slice(1).split("=")[0] ?? "")) {
          safeHash = `#${redactQueryParametersByTracker(safeHash.slice(1), activeTracker.removed, activeTracker.matched)}`;
        } else {
          safeHash = redactPlainFragmentByTracker(
            safeHash,
            activeTracker.removed,
            activeTracker.matched,
          );
        }
      } else {
        safeHash = redactPlainFragmentByTracker(
          safeHash,
          activeTracker.removed,
          activeTracker.matched,
        );
      }
    }
    return `${baseScheme}${safeAuthority}${safePathPart}${safeQuery}${safeHash}`;
  }

  if (trimmed.includes("=") && !/\s/.test(trimmed.split("=")[0] ?? "")) {
    const rawQuery = trimmed.startsWith("?") ? trimmed.slice(1) : trimmed;
    let serialized = sanitizeQuerySegment(rawQuery, depth, activeTracker);
    if (activeTracker.removed.size > 0) {
      serialized = redactQueryParametersByTracker(
        serialized,
        activeTracker.removed,
        activeTracker.matched,
      );
    }
    return trimmed.startsWith("?") ? `?${serialized}` : serialized;
  }

  return scrubTelemetryTextWithRemoved(input, depth, activeTracker).text;
}

function asStringValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (value instanceof String) {
    return value.valueOf();
  }
  return undefined;
}

function isJsonShapedString(trimmed: string): boolean {
  if (trimmed.startsWith("{")) {
    return /^\{(?:\s*(?:["}]|'(?:[^'\\]|\\.)*'\s*:)|\s*$)/.test(trimmed);
  }
  if (trimmed.startsWith("[")) {
    if (/^\[\d+\]\s+\S/.test(trimmed)) {
      return false;
    }
    return /^\[(?:\s*(?:[[{"']|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:\s*(?:,|\]|$))|true\b|false\b|null\b)|\s*\])/.test(
      trimmed,
    );
  }
  return false;
}

function scrubSerializedJsonIfApplicable(
  value: string,
  tracker?: TelemetryRedactionTracker,
  jsonDepth = 0,
): string | null {
  const trimmed = value.trim();
  if (isJsonShapedString(trimmed)) {
    const activeTracker = tracker ?? createRedactionTracker();
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const sanitized = sanitizeTelemetryContext(parsed, undefined, 0, activeTracker);
      const finalized =
        activeTracker.removed.size > 0
          ? redactCorrelatedValue(
              sanitized,
              activeTracker.removed,
              0,
              undefined,
              activeTracker.matched,
            )
          : sanitized;
      return JSON.stringify(finalized);
    } catch {
      const jsonKvRegex = /"([A-Za-z0-9_.-]+)"[ \t]*:[ \t]*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?)/g;
      let kvMatch: RegExpExecArray | null;
      while ((kvMatch = jsonKvRegex.exec(trimmed)) !== null) {
        if (kvMatch[1] && kvMatch[2] && isSensitiveTelemetryKey(kvMatch[1])) {
          recordRemovedSecret(activeTracker, kvMatch[2]);
        }
      }
      markTrackerOverflow(activeTracker);
      return "[REDACTED]";
    }
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const unwrapped: unknown = JSON.parse(trimmed);
      if (typeof unwrapped === "string") {
        if (jsonDepth >= 3) {
          const activeTracker = tracker ?? createRedactionTracker();
          markTrackerOverflow(activeTracker);
          return "[REDACTED]";
        }
        const innerScrubbed = scrubSerializedJsonIfApplicable(unwrapped, tracker, jsonDepth + 1);
        if (innerScrubbed !== null) {
          return JSON.stringify(innerScrubbed);
        }
        const activeTracker = tracker ?? createRedactionTracker();
        return JSON.stringify(scrubTelemetryTextWithRemoved(unwrapped, 0, activeTracker).text);
      }
    } catch {
      // Ordinary quoted non-JSON text continues on the existing text path.
    }
  }
  return null;
}

function isFormEncodedBody(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith("<")) {
    return false;
  }
  const eqIdx = trimmed.indexOf("=");
  if (eqIdx <= 0) {
    return false;
  }
  const firstKey = safeDecodeComponent(trimmed.slice(0, eqIdx), true);
  if (/\s/.test(firstKey)) {
    return false;
  }
  return (
    trimmed.includes("&") || isSensitiveTelemetryKey(firstKey) || /^[a-zA-Z0-9_.-]+$/.test(firstKey)
  );
}

function collectSensitiveScalars(
  value: unknown,
  tracker: TelemetryRedactionTracker,
  depth = 0,
  isAuthSchemeValue = false,
): void {
  if (tracker.collectionOverflowed) {
    return;
  }
  const strVal = asStringValue(value);
  if (strVal !== undefined) {
    recordRemovedSecret(tracker, strVal, isAuthSchemeValue);
    scrubSensitiveText(strVal, tracker);
    if (
      /^\s*(?:POINT|LINESTRING|POLYGON|MULTI(?:POINT|LINESTRING|POLYGON)|GEOMETRYCOLLECTION)\b/i.test(
        strVal,
      )
    ) {
      for (const coordToken of strVal.match(/-?\d+(?:\.\d+)?/g) ?? []) {
        recordCoordMatch(tracker, coordToken);
      }
    }
    const trimmed = strVal.trim();
    if (isJsonShapedString(trimmed)) {
      if (depth < 4) {
        try {
          const parsed: unknown = JSON.parse(trimmed);
          collectSensitiveScalars(parsed, tracker, depth + 1, isAuthSchemeValue);
        } catch {
          markTrackerOverflow(tracker);
        }
      } else {
        markTrackerOverflow(tracker);
      }
    } else if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      try {
        const unwrapped: unknown = JSON.parse(trimmed);
        if (typeof unwrapped === "string") {
          if (depth < 4) {
            collectSensitiveScalars(unwrapped, tracker, depth + 1, isAuthSchemeValue);
          } else {
            markTrackerOverflow(tracker);
          }
        }
      } catch {
        // Ordinary quoted non-JSON text continues without failing closed.
      }
    }
    return;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    recordRemovedSecret(tracker, String(value));
    return;
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  if (depth >= 4) {
    tracker.wholeValueRedacted = true;
    tracker.collectionOverflowed = true;
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (tracker.collectionOverflowed) {
        return;
      }
      collectSensitiveScalars(item, tracker, depth + 1, isAuthSchemeValue);
    }
    return;
  }
  for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
    if (tracker.collectionOverflowed) {
      return;
    }
    scrubSensitiveText(childKey, tracker);
    if (/^[+-]?\d{1,3}\.\d+$/.test(childKey.trim())) {
      recordCoordMatch(tracker, childKey.trim());
    }
    collectSensitiveScalars(childValue, tracker, depth + 1);
  }
}

const VALID_SENTRY_MESSAGE_PARAM_KEY = /^sentry\.message\.parameter\.(?:0|[1-9]\d{0,2})$/;

function isReservedSentryMessageAttrKey(key: string): boolean {
  return key === "sentry.message.template" || VALID_SENTRY_MESSAGE_PARAM_KEY.test(key);
}

/**
 * Recursively redacts sensitive keys and text values from telemetry context objects.
 */
export function sanitizeTelemetryContext(
  value: unknown,
  key?: string,
  depth = 0,
  tracker?: TelemetryRedactionTracker,
): unknown {
  if (key && isSensitiveTelemetryKey(key)) {
    if (tracker) {
      collectSensitiveScalars(value, tracker, 0, isAuthorizationHeaderKey(key));
      const cookieKind = normalizeCookieHeaderKind(key);
      if (cookieKind) {
        const isSetCookie = cookieKind === "set-cookie";
        const cookieEntries = Array.isArray(value) ? value : [value];
        for (const entry of cookieEntries) {
          const entryStr = asStringValue(entry);
          if (entryStr === undefined) {
            continue;
          }
          collectCookieValuesFromHeader(tracker, isSetCookie, entryStr);
        }
      }
    }
    return "[REDACTED]";
  }
  if (
    key &&
    CORRELATION_ID_KEY_PATTERN.test(key) &&
    typeof value === "string" &&
    VALID_CORRELATION_ID_PATTERN.test(value) &&
    !(tracker && tracker.removed.has(value))
  ) {
    return value;
  }
  const stringValue = asStringValue(value);
  if (stringValue !== undefined) {
    const scrubbedJson = scrubSerializedJsonIfApplicable(stringValue, tracker);
    if (scrubbedJson !== null) {
      return scrubbedJson;
    }
    const hasWhitespace = /\s/.test(stringValue.trim());
    if (
      !hasWhitespace &&
      ((key && URL_BEARING_KEY_PATTERN.test(key)) ||
        /^https?:\/\//i.test(stringValue) ||
        ((stringValue.startsWith("/") || /^[^\s?&=]+\?/.test(stringValue)) &&
          (stringValue.includes("?") || stringValue.includes("#"))) ||
        isFormEncodedBody(stringValue))
    ) {
      return scrubUrlOrQueryString(stringValue, 0, tracker);
    }
    return scrubTelemetryTextWithRemoved(stringValue, 0, tracker).text;
  }
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    tracker &&
    tracker.removed.size > 0 &&
    tracker.removed.has(String(value))
  ) {
    tracker.matched?.add(String(value));
    return "[REDACTED]";
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (depth >= 4) {
    if (tracker) {
      markTrackerOverflow(tracker);
    }
    return "[TRUNCATED]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeTelemetryContext(item, undefined, depth + 1, tracker));
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => {
      const safeKey = isReservedSentryMessageAttrKey(childKey)
        ? childKey
        : scrubTelemetryTextWithRemoved(childKey, 0, tracker).text;
      return [safeKey, sanitizeTelemetryContext(childValue, childKey, depth + 1, tracker)];
    }),
  );
}

const SENTRY_SCHEMA_KEYS = new Set([
  "message",
  "transaction",
  "user",
  "tags",
  "logentry",
  "formatted",
  "params",
  "exception",
  "values",
  "type",
  "value",
  "stacktrace",
  "frames",
  "filename",
  "abs_path",
  "module",
  "function",
  "vars",
  "breadcrumbs",
  "data",
  "arguments",
  "debug_meta",
  "images",
  "code_file",
  "extra",
  "contexts",
  "request",
  "url",
  "query_string",
  "headers",
  "cookies",
  "name",
  "description",
  "attributes",
]);

function createCorrelatedTracker(
  removed: Set<string>,
  matchedOut?: Set<string>,
): TelemetryRedactionTracker {
  let bytes = 0;
  for (const secret of removed) {
    bytes += secret.length;
  }
  return {
    removed,
    wholeValueRedacted: false,
    totalSecretBytes: bytes,
    preloadedSecretCount: removed.size,
    preloadedSecretBytes: bytes,
    matched: matchedOut,
  };
}

function redactCorrelatedValue(
  item: unknown,
  removed: Set<string>,
  depth = 0,
  _parentKey?: string,
  matchedOut?: Set<string>,
): unknown {
  const strVal = asStringValue(item);
  if (strVal !== undefined) {
    if (removed.has(strVal)) {
      matchedOut?.add(strVal);
      return "[REDACTED]";
    }
    const trimmed = strVal.trim();
    if (trimmed && !/\s/.test(trimmed) && isUrlLikeString(trimmed)) {
      const urlTracker = createCorrelatedTracker(removed, matchedOut);
      return scrubUrlOrQueryString(strVal, 0, urlTracker);
    }
    if (trimmed && isJsonShapedString(trimmed)) {
      const jsonTracker = createCorrelatedTracker(removed, matchedOut);
      return scrubSerializedJsonIfApplicable(strVal, jsonTracker) ?? "[REDACTED]";
    }
    const withEmbeddedUrls =
      strVal.includes("?") || strVal.includes("#") || strVal.includes("//")
        ? strVal.replace(EMBEDDED_URL_PATTERN, (match) =>
            scrubUrlOrQueryString(match, 0, createCorrelatedTracker(removed, matchedOut)),
          )
        : strVal;
    return replaceRepeatedSecrets(withEmbeddedUrls, removed, false, matchedOut);
  }
  if (typeof item === "number" && Number.isFinite(item) && removed.has(String(item))) {
    matchedOut?.add(String(item));
    return "[REDACTED]";
  }
  if (item === null || typeof item !== "object") {
    return item;
  }
  if (depth >= 12) {
    return "[TRUNCATED]";
  }
  if (Array.isArray(item)) {
    return item.map((el) => redactCorrelatedValue(el, removed, depth + 1, undefined, matchedOut));
  }
  return Object.fromEntries(
    Object.entries(item as Record<string, unknown>).map(([k, v]) => [
      isReservedSentryMessageAttrKey(k)
        ? k
        : (redactCorrelatedValue(k, removed, depth + 1, undefined, matchedOut) as string),
      redactCorrelatedValue(v, removed, depth + 1, k, matchedOut),
    ]),
  );
}

function collectSensitiveTemplateParamIndices(template: string, paramsLength: number): Set<number> {
  const sensitiveIndices = new Set<number>();
  const placeholderRegex = /%%|%[csdifjoO]|\{(\d+)\}/g;
  let seqIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = placeholderRegex.exec(template)) !== null) {
    const spec = match[0];
    if (spec === "%%") {
      continue;
    }
    const targetIdx = match[1] !== undefined ? Number(match[1]) : seqIdx++;
    if (spec === "%c" || targetIdx >= paramsLength) {
      continue;
    }
    const prefix = template.slice(0, match.index);
    const assignMatch =
      /(?:^|[\s&,;({[?#])(["']?)([A-Za-z0-9_.-]+(?:\[[^\][\s]{0,64}\])*)\1[ \t]*[:=][ \t]*["']?$/.exec(
        prefix,
      );
    const schemeMatch =
      /(?:^|[\s"'&,;({[])(?:Basic|Bearer|Digest|Token|ApiKey|Negotiate|DPoP|HOBA|Mutual)[ \t]+["']?$/i.exec(
        prefix,
      );
    if ((assignMatch?.[2] && isSensitiveTelemetryKey(assignMatch[2])) || schemeMatch) {
      sensitiveIndices.add(targetIdx);
    }
  }
  return sensitiveIndices;
}

function collectMultiWordSensitiveParam(
  rawText: string | undefined,
  rawParam: unknown,
  tracker: TelemetryRedactionTracker,
): boolean {
  const paramStr = asStringValue(rawParam);
  if (!rawText || paramStr === undefined || !paramStr.includes(" ")) {
    return false;
  }
  for (const secret of tracker.removed) {
    if (secret.length >= 1 && paramStr.startsWith(`${secret} `) && rawText.includes(paramStr)) {
      collectSensitiveScalars(rawParam, tracker);
      return true;
    }
  }
  return false;
}

function runScrubSentryBreadcrumbPass<
  T extends { message?: string; data?: Record<string, unknown> },
>(breadcrumb: T, tracker: TelemetryRedactionTracker, forceRedactArgs: boolean): T {
  const rawMessage = asStringValue(breadcrumb.message);
  const rawResult =
    rawMessage !== undefined ? scrubTelemetryTextWithRemoved(rawMessage, 0, tracker) : null;
  let scrubbedMessage = rawResult?.text;
  let scrubbedData = breadcrumb.data
    ? (sanitizeTelemetryContext(breadcrumb.data, undefined, 0, tracker) as Record<string, unknown>)
    : undefined;

  const rawArgs = Array.isArray(breadcrumb.data?.arguments) ? breadcrumb.data.arguments : null;
  if (
    rawArgs &&
    rawArgs.length > 0 &&
    typeof rawArgs[0] === "string" &&
    /%[csdifjoO]/.test(rawArgs[0])
  ) {
    const resolvedFromArgs = formatLogEntryTemplate(rawArgs[0], rawArgs.slice(1));
    const argsResult = scrubTelemetryTextWithRemoved(resolvedFromArgs, 0, tracker);
    const sensitiveArgIndices = collectSensitiveTemplateParamIndices(
      rawArgs[0],
      rawArgs.length - 1,
    );
    for (const argIdx of sensitiveArgIndices) {
      collectSensitiveScalars(rawArgs[argIdx + 1], tracker);
    }
    if (argsResult.text !== resolvedFromArgs || sensitiveArgIndices.size > 0 || forceRedactArgs) {
      scrubbedMessage = argsResult.text;
      if (scrubbedData && Array.isArray(scrubbedData.arguments)) {
        scrubbedData = {
          ...scrubbedData,
          arguments: scrubbedData.arguments.map((arg, idx) =>
            idx > 0 && sensitiveArgIndices.has(idx - 1)
              ? "[REDACTED]"
              : argsResult.wholeValueRedacted || forceRedactArgs
                ? "[REDACTED]"
                : redactCorrelatedValue(arg, tracker.removed, 0, undefined, tracker.matched),
          ),
        };
      }
    }
  }

  if (Array.isArray(rawArgs) && Array.isArray(scrubbedData?.arguments)) {
    let collectedMultiWord = false;
    const nextArgs = scrubbedData.arguments.map((arg, idx) => {
      if (collectMultiWordSensitiveParam(rawMessage, rawArgs[idx], tracker)) {
        collectedMultiWord = true;
        return "[REDACTED]";
      }
      return arg;
    });
    if (collectedMultiWord) {
      scrubbedData = { ...scrubbedData, arguments: nextArgs };
      if (rawMessage !== undefined) {
        scrubbedMessage = scrubTelemetryTextWithRemoved(rawMessage, 0, tracker).text;
      }
    }
  }

  if ((tracker.removed.size > 0 || tracker.wholeValueRedacted || forceRedactArgs) && scrubbedData) {
    if ((tracker.wholeValueRedacted || forceRedactArgs) && Array.isArray(scrubbedData.arguments)) {
      scrubbedData = {
        ...scrubbedData,
        arguments: scrubbedData.arguments.map(() => "[REDACTED]"),
      };
    }
    if (tracker.removed.size > 0) {
      scrubbedData = redactCorrelatedValue(
        scrubbedData,
        tracker.removed,
        0,
        undefined,
        tracker.matched,
      ) as Record<string, unknown>;
    }
  }

  if (scrubbedMessage !== undefined && tracker.removed.size > 0) {
    const sourceMessage =
      rawMessage !== undefined && scrubbedMessage === rawResult?.text
        ? rawMessage
        : scrubbedMessage;
    scrubbedMessage = scrubTelemetryTextWithRemoved(sourceMessage, 0, tracker).text;
  }

  return {
    ...breadcrumb,
    ...(scrubbedMessage !== undefined ? { message: scrubbedMessage } : {}),
    ...(scrubbedData ? { data: scrubbedData } : {}),
  };
}

function failClosedTelemetryValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string" || value instanceof String || typeof value === "number") {
    return "[REDACTED]";
  }
  if (typeof value !== "object") {
    return value;
  }
  if (depth >= 4) {
    return "[REDACTED]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => failClosedTelemetryValue(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      isReservedSentryMessageAttrKey(k) ? k : "[REDACTED]",
      failClosedTelemetryValue(v, depth + 1),
    ]),
  );
}

function failClosedSentryBreadcrumb<T extends { message?: string; data?: Record<string, unknown> }>(
  breadcrumb: T,
): T {
  return {
    ...breadcrumb,
    ...(breadcrumb.message !== undefined ? { message: "[REDACTED]" } : {}),
    ...(breadcrumb.data
      ? { data: failClosedTelemetryValue(breadcrumb.data) as Record<string, unknown> }
      : {}),
  };
}

function failClosedSentrySpan<
  T extends {
    description?: string;
    data?: Record<string, unknown>;
    name?: string;
    attributes?: Record<string, unknown>;
  },
>(span: T): T {
  return {
    ...span,
    ...(span.description !== undefined ? { description: "[REDACTED]" } : {}),
    ...(span.name !== undefined ? { name: "[REDACTED]" } : {}),
    ...(span.data ? { data: failClosedTelemetryValue(span.data) as Record<string, unknown> } : {}),
    ...(span.attributes
      ? { attributes: failClosedTelemetryValue(span.attributes) as Record<string, unknown> }
      : {}),
  };
}

function failClosedSentryLog<
  T extends {
    message?: string | { valueOf(): string };
    attributes?: Record<string, unknown>;
  },
>(log: T): T {
  return {
    ...log,
    ...(log.message !== undefined ? { message: "[REDACTED]" } : {}),
    ...(log.attributes
      ? { attributes: failClosedTelemetryValue(log.attributes) as Record<string, unknown> }
      : {}),
  };
}

/**
 * Scrubs sensitive tokens, phone numbers, and coordinates from a Sentry-like breadcrumb.
 */
export function scrubSentryBreadcrumb<
  T extends { message?: string; data?: Record<string, unknown> },
>(breadcrumb: T, sharedTracker?: TelemetryRedactionTracker): T {
  const tracker = resolveSharedTracker(sharedTracker);
  const initialRemovedSize = tracker.removed.size;
  const initialWholeRedacted = tracker.wholeValueRedacted;
  const firstPass = runScrubSentryBreadcrumbPass(breadcrumb, tracker, initialWholeRedacted);
  const result =
    tracker.removed.size === initialRemovedSize &&
    tracker.wholeValueRedacted === initialWholeRedacted
      ? firstPass
      : runScrubSentryBreadcrumbPass(breadcrumb, tracker, tracker.wholeValueRedacted);
  return tracker.collectionOverflowed ? failClosedSentryBreadcrumb(result) : result;
}

type SentryStackFrameLike = {
  filename?: string;
  abs_path?: string;
  module?: string;
  function?: string;
  raw_function?: string;
  context_line?: string;
  pre_context?: string[];
  post_context?: string[];
  source_link?: string;
  lineno?: number;
  colno?: number;
  vars?: Record<string, unknown>;
};

export const SENTRY_WEB_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpBodies: [] as [],
  databaseQueryData: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  urlQueryParams: {
    deny: [
      "lat",
      "lng",
      "latlng",
      "latitude",
      "longitude",
      "coord",
      "coords",
      "coordinate",
      "coordinates",
      "exact_current_geog",
      "phone",
      "phone_e164",
      "email",
      "token",
      "access_token",
      "secret",
      "apikey",
      "jwt",
    ],
  },
  httpHeaders: {
    request: { deny: ["authorization", "cookie", "set-cookie", "x-api-key", "apikey"] },
    response: { deny: ["set-cookie"] },
  },
};

function safeParamString(val: unknown): string {
  try {
    return String(val);
  } catch {
    return "[UNSERIALIZABLE]";
  }
}

function formatLogEntryTemplate(template: string, params: unknown[]): string {
  let idx = 0;
  return template.replace(/%%|%[csdifjoO]|\{(\d+)\}/g, (match, indexStr) => {
    if (match === "%%") {
      return "%";
    }
    if (indexStr !== undefined) {
      const index = Number(indexStr);
      return index < params.length ? safeParamString(params[index]) : match;
    }
    const val = idx < params.length ? params[idx++] : undefined;
    if (match === "%c") {
      return val !== undefined ? "" : match;
    }
    if (match === "%j") {
      if (val === undefined) {
        return match;
      }
      try {
        return JSON.stringify(val) ?? safeParamString(val);
      } catch {
        return safeParamString(val);
      }
    }
    return val !== undefined ? safeParamString(val) : match;
  });
}

/**
 * Scrubs sensitive tokens, phone numbers, and coordinates from a Sentry-like event before send.
 */
function runScrubSentryEventPass<
  T extends {
    message?: string | { valueOf(): string };
    transaction?: string;
    user?: Record<string, unknown>;
    tags?: Record<string, unknown>;
    logentry?: {
      message?: string;
      formatted?: string;
      params?: unknown[];
    };
    exception?: {
      values?: Array<{
        type?: string | { valueOf(): string };
        value?: string | { valueOf(): string };
        stacktrace?: { frames?: SentryStackFrameLike[] };
      }>;
    };
    breadcrumbs?: Array<{ message?: string; data?: Record<string, unknown> }>;
    spans?: Array<{
      description?: string;
      data?: Record<string, unknown>;
      name?: string;
      attributes?: Record<string, unknown>;
    }>;
    debug_meta?: {
      images?: Array<{ code_file?: string }>;
    };
    extra?: Record<string, unknown>;
    contexts?: Record<string, unknown>;
    request?: {
      url?: string;
      query_string?: unknown;
      headers?: Record<string, unknown>;
      cookies?: unknown;
      data?: unknown;
    };
  },
>(
  event: T,
  tracker: TelemetryRedactionTracker,
  forceRedactLogParams: boolean,
): { scrubbed: T; logEntryWholeValueRedacted: boolean } {
  let logEntryWholeValueRedacted = forceRedactLogParams;
  const rawEventMessage = asStringValue(event.message);
  const scrubbed: Record<string, unknown> = {
    ...event,
    ...(rawEventMessage !== undefined
      ? { message: scrubTelemetryTextWithRemoved(rawEventMessage, 0, tracker).text }
      : {}),
    ...(typeof event.transaction === "string"
      ? { transaction: scrubUrlOrQueryString(event.transaction, 0, tracker) }
      : {}),
    ...(event.user ? { user: sanitizeTelemetryContext(event.user, undefined, 0, tracker) } : {}),
    ...(event.tags ? { tags: sanitizeTelemetryContext(event.tags, undefined, 0, tracker) } : {}),
    ...(event.logentry
      ? (() => {
          const logEntryTracker: TelemetryRedactionTracker = {
            removed: tracker.removed,
            wholeValueRedacted: forceRedactLogParams,
            collectionOverflowed: tracker.collectionOverflowed,
            totalSecretBytes: tracker.totalSecretBytes,
            preloadedSecretCount: tracker.preloadedSecretCount,
            preloadedSecretBytes: tracker.preloadedSecretBytes,
          };
          const rawLogEntryMsg =
            event.logentry.formatted ??
            (typeof event.logentry.message === "string" && Array.isArray(event.logentry.params)
              ? formatLogEntryTemplate(event.logentry.message, event.logentry.params)
              : event.logentry.message);
          if (typeof rawLogEntryMsg === "string") {
            scrubTelemetryTextWithRemoved(rawLogEntryMsg, 0, logEntryTracker);
          }
          let scrubbedLogMessage =
            typeof event.logentry.message === "string"
              ? scrubTelemetryTextWithRemoved(event.logentry.message, 0, logEntryTracker).text
              : undefined;
          let scrubbedLogFormatted =
            typeof event.logentry.formatted === "string"
              ? scrubTelemetryTextWithRemoved(event.logentry.formatted, 0, logEntryTracker).text
              : undefined;
          const sensitiveParamIndices =
            typeof event.logentry.message === "string" && Array.isArray(event.logentry.params)
              ? collectSensitiveTemplateParamIndices(
                  event.logentry.message,
                  event.logentry.params.length,
                )
              : new Set<number>();
          if (Array.isArray(event.logentry.params)) {
            for (const pIdx of sensitiveParamIndices) {
              collectSensitiveScalars(event.logentry.params[pIdx], logEntryTracker);
            }
          }
          const multiWordLogParamIndices = new Set<number>();
          if (Array.isArray(event.logentry.params)) {
            event.logentry.params.forEach((rawParam, idx) => {
              if (
                collectMultiWordSensitiveParam(
                  typeof rawLogEntryMsg === "string" ? rawLogEntryMsg : rawEventMessage,
                  rawParam,
                  logEntryTracker,
                )
              ) {
                multiWordLogParamIndices.add(idx);
              }
            });
          }
          if (multiWordLogParamIndices.size > 0) {
            if (typeof event.logentry.message === "string") {
              scrubbedLogMessage = scrubTelemetryTextWithRemoved(
                event.logentry.message,
                0,
                logEntryTracker,
              ).text;
            }
            if (typeof event.logentry.formatted === "string") {
              scrubbedLogFormatted = scrubTelemetryTextWithRemoved(
                event.logentry.formatted,
                0,
                logEntryTracker,
              ).text;
            }
          }
          let scrubbedParams = Array.isArray(event.logentry.params)
            ? (sanitizeTelemetryContext(
                event.logentry.params,
                undefined,
                0,
                logEntryTracker,
              ) as unknown[])
            : undefined;
          if (
            scrubbedParams &&
            (logEntryTracker.removed.size > 0 ||
              logEntryTracker.wholeValueRedacted ||
              sensitiveParamIndices.size > 0 ||
              multiWordLogParamIndices.size > 0)
          ) {
            scrubbedParams = scrubbedParams.map((param, idx) =>
              logEntryTracker.wholeValueRedacted ||
              sensitiveParamIndices.has(idx) ||
              multiWordLogParamIndices.has(idx)
                ? "[REDACTED]"
                : redactCorrelatedValue(param, logEntryTracker.removed),
            );
          }
          if (logEntryTracker.wholeValueRedacted) {
            logEntryWholeValueRedacted = true;
          }
          if (logEntryTracker.collectionOverflowed) {
            tracker.collectionOverflowed = true;
          }
          if (logEntryTracker.totalSecretBytes !== undefined) {
            tracker.totalSecretBytes = logEntryTracker.totalSecretBytes;
          }
          return {
            logentry: {
              ...event.logentry,
              ...(scrubbedLogMessage !== undefined ? { message: scrubbedLogMessage } : {}),
              ...(scrubbedLogFormatted !== undefined ? { formatted: scrubbedLogFormatted } : {}),
              ...(scrubbedParams ? { params: scrubbedParams } : {}),
            },
          };
        })()
      : {}),
    ...(event.exception?.values
      ? {
          exception: {
            ...event.exception,
            values: event.exception.values.map((v) => {
              const rawExceptionType = asStringValue(v.type);
              const rawExceptionValue = asStringValue(v.value);
              return {
                ...v,
                ...(rawExceptionType !== undefined
                  ? { type: scrubTelemetryTextWithRemoved(rawExceptionType, 0, tracker).text }
                  : {}),
                ...(rawExceptionValue !== undefined
                  ? { value: scrubTelemetryTextWithRemoved(rawExceptionValue, 0, tracker).text }
                  : {}),
                ...(v.stacktrace?.frames
                  ? {
                      stacktrace: {
                        ...v.stacktrace,
                        frames: v.stacktrace.frames.map((frame) => ({
                          ...frame,
                          ...(typeof frame.filename === "string"
                            ? {
                                filename: scrubTelemetryTextWithRemoved(frame.filename, 0, tracker)
                                  .text,
                              }
                            : {}),
                          ...(typeof frame.abs_path === "string"
                            ? {
                                abs_path: scrubTelemetryTextWithRemoved(frame.abs_path, 0, tracker)
                                  .text,
                              }
                            : {}),
                          ...(typeof frame.module === "string"
                            ? {
                                module: scrubTelemetryTextWithRemoved(frame.module, 0, tracker)
                                  .text,
                              }
                            : {}),
                          ...(typeof frame.function === "string"
                            ? {
                                function: scrubTelemetryTextWithRemoved(frame.function, 0, tracker)
                                  .text,
                              }
                            : {}),
                          ...(typeof frame.raw_function === "string"
                            ? {
                                raw_function: scrubTelemetryTextWithRemoved(
                                  frame.raw_function,
                                  0,
                                  tracker,
                                ).text,
                              }
                            : {}),
                          ...(typeof frame.context_line === "string"
                            ? {
                                context_line: scrubTelemetryTextWithRemoved(
                                  frame.context_line,
                                  0,
                                  tracker,
                                ).text,
                              }
                            : {}),
                          ...(Array.isArray(frame.pre_context)
                            ? {
                                pre_context: frame.pre_context.map((line) =>
                                  typeof line === "string"
                                    ? scrubTelemetryTextWithRemoved(line, 0, tracker).text
                                    : line,
                                ),
                              }
                            : {}),
                          ...(Array.isArray(frame.post_context)
                            ? {
                                post_context: frame.post_context.map((line) =>
                                  typeof line === "string"
                                    ? scrubTelemetryTextWithRemoved(line, 0, tracker).text
                                    : line,
                                ),
                              }
                            : {}),
                          ...(typeof frame.source_link === "string"
                            ? {
                                source_link: scrubUrlOrQueryString(frame.source_link, 0, tracker),
                              }
                            : {}),
                          ...(frame.vars
                            ? {
                                vars: sanitizeTelemetryContext(
                                  frame.vars,
                                  undefined,
                                  0,
                                  tracker,
                                ) as Record<string, unknown>,
                              }
                            : {}),
                        })),
                      },
                    }
                  : {}),
              };
            }),
          },
        }
      : {}),
    ...(event.breadcrumbs
      ? { breadcrumbs: event.breadcrumbs.map((b) => scrubSentryBreadcrumb(b, tracker)) }
      : {}),
    ...(Array.isArray(event.spans)
      ? { spans: event.spans.map((span) => scrubSentrySpan(span, tracker)) }
      : {}),
    ...(event.debug_meta?.images
      ? {
          debug_meta: {
            ...event.debug_meta,
            images: event.debug_meta.images.map((img) => ({
              ...img,
              ...(typeof img.code_file === "string"
                ? { code_file: scrubTelemetryTextWithRemoved(img.code_file, 0, tracker).text }
                : {}),
            })),
          },
        }
      : {}),
    ...(event.extra ? { extra: sanitizeTelemetryContext(event.extra, undefined, 0, tracker) } : {}),
    ...(event.contexts
      ? { contexts: sanitizeTelemetryContext(event.contexts, undefined, 0, tracker) }
      : {}),
    ...(event.request
      ? {
          request: {
            ...event.request,
            ...(typeof event.request.url === "string"
              ? { url: scrubUrlOrQueryString(event.request.url, 0, tracker) }
              : {}),
            ...(event.request.query_string !== undefined && event.request.query_string !== null
              ? {
                  query_string:
                    typeof event.request.query_string === "string"
                      ? scrubUrlOrQueryString(event.request.query_string, 0, tracker)
                      : Array.isArray(event.request.query_string)
                        ? event.request.query_string.map((entry) =>
                            Array.isArray(entry) && entry.length >= 2
                              ? [
                                  scrubTelemetryTextWithRemoved(String(entry[0]), 0, tracker).text,
                                  isSensitiveTelemetryKey(String(entry[0]))
                                    ? (() => {
                                        collectSensitiveScalars(
                                          entry[1],
                                          tracker,
                                          0,
                                          isAuthorizationHeaderKey(String(entry[0])),
                                        );
                                        return "[REDACTED]";
                                      })()
                                    : sanitizeTelemetryContext(entry[1], undefined, 0, tracker),
                                ]
                              : sanitizeTelemetryContext(entry, undefined, 0, tracker),
                          )
                        : typeof event.request.query_string === "object"
                          ? Object.fromEntries(
                              Object.entries(
                                event.request.query_string as Record<string, unknown>,
                              ).map(([k, v]) => [
                                scrubTelemetryTextWithRemoved(k, 0, tracker).text,
                                isSensitiveTelemetryKey(k)
                                  ? (() => {
                                      collectSensitiveScalars(
                                        v,
                                        tracker,
                                        0,
                                        isAuthorizationHeaderKey(k),
                                      );
                                      return "[REDACTED]";
                                    })()
                                  : sanitizeTelemetryContext(v, k, 0, tracker),
                              ]),
                            )
                          : sanitizeTelemetryContext(
                              event.request.query_string,
                              undefined,
                              0,
                              tracker,
                            ),
                }
              : {}),
            ...(event.request.headers
              ? { headers: sanitizeTelemetryContext(event.request.headers, undefined, 0, tracker) }
              : {}),
            ...(event.request.cookies !== undefined
              ? { cookies: sanitizeTelemetryContext(event.request.cookies, "cookie", 0, tracker) }
              : {}),
            ...(event.request.data !== undefined
              ? { data: sanitizeTelemetryContext(event.request.data, undefined, 0, tracker) }
              : {}),
          },
        }
      : {}),
  };

  return { scrubbed: scrubbed as T, logEntryWholeValueRedacted };
}

/**
 * Scrubs sensitive tokens, phone numbers, and coordinates from a Sentry-like event before send.
 */
export function scrubSentryEvent<
  T extends {
    message?: string | { valueOf(): string };
    transaction?: string;
    user?: Record<string, unknown>;
    tags?: Record<string, unknown>;
    logentry?: {
      message?: string;
      formatted?: string;
      params?: unknown[];
    };
    exception?: {
      values?: Array<{
        type?: string | { valueOf(): string };
        value?: string | { valueOf(): string };
        stacktrace?: { frames?: SentryStackFrameLike[] };
      }>;
    };
    breadcrumbs?: Array<{ message?: string; data?: Record<string, unknown> }>;
    spans?: Array<{
      description?: string;
      data?: Record<string, unknown>;
      name?: string;
      attributes?: Record<string, unknown>;
    }>;
    debug_meta?: {
      images?: Array<{ code_file?: string }>;
    };
    extra?: Record<string, unknown>;
    contexts?: Record<string, unknown>;
    request?: {
      url?: string;
      query_string?: unknown;
      headers?: Record<string, unknown>;
      cookies?: unknown;
      data?: unknown;
    };
  },
>(event: T, sharedTracker?: TelemetryRedactionTracker): T {
  const tracker = resolveSharedTracker(sharedTracker);
  const initialRemovedSize = tracker.removed.size;
  const initialWholeRedacted = tracker.wholeValueRedacted;
  const firstPass = runScrubSentryEventPass(event, tracker, initialWholeRedacted);
  const result =
    tracker.removed.size === initialRemovedSize &&
    tracker.wholeValueRedacted === initialWholeRedacted &&
    !firstPass.logEntryWholeValueRedacted
      ? firstPass.scrubbed
      : runScrubSentryEventPass(
          event,
          tracker,
          firstPass.logEntryWholeValueRedacted || tracker.wholeValueRedacted,
        ).scrubbed;
  return tracker.collectionOverflowed ? failClosedSentryEvent(result) : result;
}

function failClosedSentryEvent<
  T extends {
    message?: string | { valueOf(): string };
    transaction?: string;
    user?: Record<string, unknown>;
    tags?: Record<string, unknown>;
    logentry?: {
      message?: string;
      formatted?: string;
      params?: unknown[];
    };
    exception?: {
      values?: Array<{
        type?: string | { valueOf(): string };
        value?: string | { valueOf(): string };
        stacktrace?: { frames?: SentryStackFrameLike[] };
      }>;
    };
    breadcrumbs?: Array<{ message?: string; data?: Record<string, unknown> }>;
    spans?: Array<{
      description?: string;
      data?: Record<string, unknown>;
      name?: string;
      attributes?: Record<string, unknown>;
    }>;
    debug_meta?: {
      images?: Array<{ code_file?: string }>;
    };
    extra?: Record<string, unknown>;
    contexts?: Record<string, unknown>;
    request?: {
      url?: string;
      query_string?: unknown;
      headers?: Record<string, unknown>;
      cookies?: unknown;
      data?: unknown;
    };
  },
>(scrubbed: T): T {
  return {
    ...scrubbed,
    ...(scrubbed.message !== undefined ? { message: "[REDACTED]" } : {}),
    ...(scrubbed.transaction !== undefined ? { transaction: "[REDACTED]" } : {}),
    ...(scrubbed.logentry
      ? {
          logentry: {
            ...scrubbed.logentry,
            ...(scrubbed.logentry.message !== undefined ? { message: "[REDACTED]" } : {}),
            ...(scrubbed.logentry.formatted !== undefined ? { formatted: "[REDACTED]" } : {}),
            ...(Array.isArray(scrubbed.logentry.params)
              ? { params: scrubbed.logentry.params.map(() => "[REDACTED]") }
              : {}),
          },
        }
      : {}),
    ...(scrubbed.exception?.values
      ? {
          exception: {
            ...scrubbed.exception,
            values: scrubbed.exception.values.map((v) => ({
              ...v,
              ...(v.type !== undefined ? { type: "[REDACTED]" } : {}),
              ...(v.value !== undefined ? { value: "[REDACTED]" } : {}),
              ...(v.stacktrace?.frames
                ? {
                    stacktrace: {
                      ...v.stacktrace,
                      frames: v.stacktrace.frames.map((frame) => ({
                        ...frame,
                        ...(frame.filename !== undefined ? { filename: "[REDACTED]" } : {}),
                        ...(frame.abs_path !== undefined ? { abs_path: "[REDACTED]" } : {}),
                        ...(frame.module !== undefined ? { module: "[REDACTED]" } : {}),
                        ...(frame.function !== undefined ? { function: "[REDACTED]" } : {}),
                        ...(frame.raw_function !== undefined ? { raw_function: "[REDACTED]" } : {}),
                        ...(frame.context_line !== undefined ? { context_line: "[REDACTED]" } : {}),
                        ...(Array.isArray(frame.pre_context)
                          ? { pre_context: frame.pre_context.map(() => "[REDACTED]") }
                          : {}),
                        ...(Array.isArray(frame.post_context)
                          ? { post_context: frame.post_context.map(() => "[REDACTED]") }
                          : {}),
                        ...(frame.source_link !== undefined ? { source_link: "[REDACTED]" } : {}),
                        ...(frame.vars
                          ? {
                              vars: failClosedTelemetryValue(frame.vars) as Record<string, unknown>,
                            }
                          : {}),
                      })),
                    },
                  }
                : {}),
            })),
          },
        }
      : {}),
    ...(scrubbed.debug_meta?.images
      ? {
          debug_meta: {
            ...scrubbed.debug_meta,
            images: scrubbed.debug_meta.images.map((img) => ({
              ...img,
              ...(img.code_file !== undefined ? { code_file: "[REDACTED]" } : {}),
            })),
          },
        }
      : {}),
    ...(scrubbed.request
      ? {
          request: {
            ...scrubbed.request,
            ...(scrubbed.request.url !== undefined ? { url: "[REDACTED]" } : {}),
            ...(scrubbed.request.query_string !== undefined
              ? { query_string: failClosedTelemetryValue(scrubbed.request.query_string) }
              : {}),
            ...(scrubbed.request.headers
              ? {
                  headers: failClosedTelemetryValue(scrubbed.request.headers) as Record<
                    string,
                    unknown
                  >,
                }
              : {}),
            ...(scrubbed.request.cookies !== undefined
              ? { cookies: failClosedTelemetryValue(scrubbed.request.cookies) }
              : {}),
            ...(scrubbed.request.data !== undefined
              ? { data: failClosedTelemetryValue(scrubbed.request.data) }
              : {}),
          },
        }
      : {}),
    ...(scrubbed.extra
      ? { extra: failClosedTelemetryValue(scrubbed.extra) as Record<string, unknown> }
      : {}),
    ...(scrubbed.contexts
      ? { contexts: failClosedTelemetryValue(scrubbed.contexts) as Record<string, unknown> }
      : {}),
    ...(scrubbed.user
      ? { user: failClosedTelemetryValue(scrubbed.user) as Record<string, unknown> }
      : {}),
    ...(scrubbed.tags
      ? { tags: failClosedTelemetryValue(scrubbed.tags) as Record<string, unknown> }
      : {}),
    ...(Array.isArray(scrubbed.breadcrumbs)
      ? {
          breadcrumbs: scrubbed.breadcrumbs.map((b) => failClosedSentryBreadcrumb(b)),
        }
      : {}),
    ...(Array.isArray(scrubbed.spans)
      ? { spans: scrubbed.spans.map((s) => failClosedSentrySpan(s)) }
      : {}),
  };
}

/**
 * Scrubs sensitive URL parameters and text from legacy and streamed Sentry spans while preserving span IDs.
 */
function runScrubSentrySpanPass<
  T extends {
    description?: string;
    data?: Record<string, unknown>;
    name?: string;
    attributes?: Record<string, unknown>;
  },
>(span: T, tracker: TelemetryRedactionTracker): T {
  const scrubbedDescription =
    typeof span.description === "string"
      ? scrubUrlOrQueryString(span.description, 0, tracker)
      : undefined;
  const scrubbedData = span.data
    ? (sanitizeTelemetryContext(span.data, undefined, 0, tracker) as Record<string, unknown>)
    : undefined;
  const scrubbedName =
    typeof span.name === "string" ? scrubUrlOrQueryString(span.name, 0, tracker) : undefined;
  const scrubbedAttributes = span.attributes
    ? (sanitizeTelemetryContext(span.attributes, undefined, 0, tracker) as Record<string, unknown>)
    : undefined;

  return {
    ...span,
    ...(scrubbedDescription !== undefined ? { description: scrubbedDescription } : {}),
    ...(scrubbedData
      ? {
          data:
            tracker.removed.size > 0
              ? (redactCorrelatedValue(scrubbedData, tracker.removed) as Record<string, unknown>)
              : scrubbedData,
        }
      : {}),
    ...(scrubbedName !== undefined ? { name: scrubbedName } : {}),
    ...(scrubbedAttributes
      ? {
          attributes:
            tracker.removed.size > 0
              ? (redactCorrelatedValue(scrubbedAttributes, tracker.removed) as Record<
                  string,
                  unknown
                >)
              : scrubbedAttributes,
        }
      : {}),
  };
}

/**
 * Scrubs sensitive URL parameters and text from legacy and streamed Sentry spans while preserving span IDs.
 */
export function scrubSentrySpan<
  T extends {
    description?: string;
    data?: Record<string, unknown>;
    name?: string;
    attributes?: Record<string, unknown>;
  },
>(span: T, sharedTracker?: TelemetryRedactionTracker): T {
  const tracker = resolveSharedTracker(sharedTracker);
  const initialRemovedSize = tracker.removed.size;
  const firstPass = runScrubSentrySpanPass(span, tracker);
  const result =
    tracker.removed.size === initialRemovedSize ? firstPass : runScrubSentrySpanPass(span, tracker);
  return tracker.collectionOverflowed ? failClosedSentrySpan(result) : result;
}

function runScrubSentryLogPass<
  T extends {
    message?: string | { valueOf(): string };
    attributes?: Record<string, unknown>;
  },
>(log: T, tracker: TelemetryRedactionTracker, forceRedactParams: boolean): T {
  const rawMessage = asStringValue(log.message);
  const template =
    typeof log.attributes?.["sentry.message.template"] === "string"
      ? log.attributes["sentry.message.template"]
      : undefined;
  let maxParamIndex = -1;
  if (log.attributes) {
    for (const attrKey of Object.keys(log.attributes)) {
      if (attrKey.startsWith("sentry.message.parameter.")) {
        const idx = Number(attrKey.slice("sentry.message.parameter.".length));
        if (Number.isInteger(idx) && idx > maxParamIndex) {
          maxParamIndex = idx;
        }
      }
    }
  }
  const sensitiveParamIndices =
    template && maxParamIndex >= 0
      ? collectSensitiveTemplateParamIndices(template, maxParamIndex + 1)
      : new Set<number>();
  if (log.attributes) {
    for (const pIdx of sensitiveParamIndices) {
      const paramKey = `sentry.message.parameter.${pIdx}`;
      if (paramKey in log.attributes) {
        collectSensitiveScalars(log.attributes[paramKey], tracker);
      }
    }
  }
  const logResult =
    rawMessage !== undefined ? scrubTelemetryTextWithRemoved(rawMessage, 0, tracker) : null;
  let scrubbedMessage = logResult?.text;
  let scrubbedAttributes = log.attributes
    ? (sanitizeTelemetryContext(log.attributes, undefined, 0, tracker) as Record<string, unknown>)
    : undefined;

  if (
    (tracker.removed.size > 0 ||
      tracker.wholeValueRedacted ||
      forceRedactParams ||
      sensitiveParamIndices.size > 0) &&
    scrubbedAttributes
  ) {
    scrubbedAttributes = Object.fromEntries(
      Object.entries(scrubbedAttributes).map(([attrKey, attrValue]) => {
        const nextKey =
          SENTRY_SCHEMA_KEYS.has(attrKey) || isReservedSentryMessageAttrKey(attrKey)
            ? attrKey
            : (redactCorrelatedValue(attrKey, tracker.removed) as string);
        if (attrKey.startsWith("sentry.message.parameter.")) {
          const pIdx = Number(attrKey.slice("sentry.message.parameter.".length));
          if (
            tracker.wholeValueRedacted ||
            forceRedactParams ||
            (Number.isInteger(pIdx) && sensitiveParamIndices.has(pIdx))
          ) {
            return [nextKey, "[REDACTED]"];
          }
          const redactedVal = redactCorrelatedValue(attrValue, tracker.removed);
          if (
            (typeof redactedVal === "string" && redactedVal.startsWith("[REDACTED] ")) ||
            collectMultiWordSensitiveParam(rawMessage, log.attributes?.[attrKey], tracker)
          ) {
            collectSensitiveScalars(log.attributes?.[attrKey], tracker);
            return [nextKey, "[REDACTED]"];
          }
          return [nextKey, redactedVal];
        }
        return [nextKey, redactCorrelatedValue(attrValue, tracker.removed)];
      }),
    );
  }

  if (rawMessage !== undefined && tracker.removed.size > 0) {
    scrubbedMessage = scrubTelemetryTextWithRemoved(rawMessage, 0, tracker).text;
  }

  return {
    ...log,
    ...(scrubbedMessage !== undefined ? { message: scrubbedMessage } : {}),
    ...(scrubbedAttributes ? { attributes: scrubbedAttributes } : {}),
  };
}

/**
 * Scrubs sensitive text and attributes from a Sentry structured log record.
 */
export function scrubSentryLog<
  T extends {
    message?: string | { valueOf(): string };
    attributes?: Record<string, unknown>;
  },
>(log: T, sharedTracker?: TelemetryRedactionTracker): T {
  const tracker = resolveSharedTracker(sharedTracker);
  const initialRemovedSize = tracker.removed.size;
  const initialWholeRedacted = tracker.wholeValueRedacted;
  const firstPass = runScrubSentryLogPass(log, tracker, initialWholeRedacted);
  const result =
    tracker.removed.size === initialRemovedSize &&
    tracker.wholeValueRedacted === initialWholeRedacted
      ? firstPass
      : runScrubSentryLogPass(log, tracker, tracker.wholeValueRedacted);
  return tracker.collectionOverflowed ? failClosedSentryLog(result) : result;
}

/**
 * Creates paired Sentry breadcrumb and event scrubbers that retain a bounded ring of removed
 * breadcrumb secrets so later events correlate and redact copies without storing secrets in scope.
 */
export function createScopedSentryScrubbers(maxTrackedBreadcrumbs = 100): {
  seedUrl: (url: string) => void;
  scrubBreadcrumb: typeof scrubSentryBreadcrumb;
  scrubEvent: typeof scrubSentryEvent;
  scrubLog: typeof scrubSentryLog;
  scrubSpan: <
    T extends {
      description?: string;
      data?: Record<string, unknown>;
      name?: string;
      attributes?: Record<string, unknown>;
    },
  >(
    span: T,
    sharedTracker?: TelemetryRedactionTracker,
    extraUrls?: string[],
  ) => T;
} {
  const breadcrumbRings: Array<{ secrets: Set<string>; overflowed: boolean } | null> = [];
  const seededUrlSecrets = new Map<
    string,
    { secrets: Set<string>; overflowed: boolean; expiresAtSeq: number }
  >();
  let breadcrumbSeq = 0;
  let evictedSeedOverflowUntilSeq = 0;
  const recordBreadcrumbSecrets = (removed: Set<string>, initialOverflowed = false): void => {
    breadcrumbSeq++;
    const secrets = new Set<string>();
    let totalBytes = 0;
    let overflowed = initialOverflowed;
    for (const secret of removed) {
      if (secret.length >= 1 && secrets.size < 512 && totalBytes + secret.length <= 65536) {
        secrets.add(secret);
        totalBytes += secret.length;
      } else if (secret.length >= 1) {
        overflowed = true;
      }
    }
    breadcrumbRings.push(secrets.size > 0 || overflowed ? { secrets, overflowed } : null);
    if (breadcrumbRings.length > maxTrackedBreadcrumbs) {
      breadcrumbRings.shift();
    }
  };
  const hasRetentionOverflow = (): boolean => {
    if (breadcrumbSeq < evictedSeedOverflowUntilSeq) {
      return true;
    }
    for (const entry of seededUrlSecrets.values()) {
      if (entry.overflowed && breadcrumbSeq < entry.expiresAtSeq) {
        return true;
      }
    }
    for (const entry of breadcrumbRings) {
      if (entry?.overflowed) {
        return true;
      }
    }
    return false;
  };
  const collectRetainedSecrets = (): Set<string> => {
    const retained = new Set<string>();
    for (const [seedUrlKey, entry] of seededUrlSecrets.entries()) {
      if (breadcrumbSeq >= entry.expiresAtSeq) {
        seededUrlSecrets.delete(seedUrlKey);
        continue;
      }
      for (const secret of entry.secrets) {
        retained.add(secret);
      }
    }
    for (const entry of breadcrumbRings) {
      if (!entry) {
        continue;
      }
      for (const secret of entry.secrets) {
        retained.add(secret);
      }
    }
    return retained;
  };
  const initializeTrackerBytes = (
    target: TelemetryRedactionTracker,
    maxSecrets = MAX_SCOPED_RETAINED_SECRETS,
    maxBytes = MAX_SCOPED_RETAINED_BYTES,
  ): void => {
    if (target.totalSecretBytes === undefined) {
      let bytes = 0;
      for (const secret of target.removed) {
        bytes += secret.length;
      }
      target.totalSecretBytes = bytes;
    }
    if (target.removed.size > maxSecrets || target.totalSecretBytes > maxBytes) {
      markTrackerOverflow(target);
    }
  };
  const mergeSharedTracker = (
    sharedTracker?: TelemetryRedactionTracker,
  ): TelemetryRedactionTracker => {
    const retained = collectRetainedSecrets();
    const validShared =
      sharedTracker &&
      typeof sharedTracker === "object" &&
      sharedTracker.removed instanceof Set &&
      typeof sharedTracker.wholeValueRedacted === "boolean"
        ? sharedTracker
        : undefined;
    if (!validShared) {
      const fresh = createRedactionTracker();
      for (const secret of retained) {
        if (
          !addTrackedSecret(fresh, secret, MAX_SCOPED_RETAINED_SECRETS, MAX_SCOPED_RETAINED_BYTES)
        ) {
          break;
        }
      }
      fresh.preloadedSecretCount = fresh.removed.size;
      fresh.preloadedSecretBytes = fresh.totalSecretBytes ?? 0;
      return fresh;
    }
    initializeTrackerBytes(validShared, MAX_SCOPED_RETAINED_SECRETS, MAX_SCOPED_RETAINED_BYTES);
    for (const secret of retained) {
      if (
        !addTrackedSecret(
          validShared,
          secret,
          MAX_SCOPED_RETAINED_SECRETS,
          MAX_SCOPED_RETAINED_BYTES,
        )
      ) {
        break;
      }
    }
    validShared.preloadedSecretCount = validShared.removed.size;
    validShared.preloadedSecretBytes = validShared.totalSecretBytes ?? 0;
    return validShared;
  };
  return {
    seedUrl: (url: string) => {
      if (!url) {
        return;
      }
      const existingSeed = seededUrlSecrets.get(url);
      if (existingSeed) {
        existingSeed.expiresAtSeq = breadcrumbSeq + maxTrackedBreadcrumbs;
        seededUrlSecrets.delete(url);
        seededUrlSecrets.set(url, existingSeed);
        return;
      }
      const tracker = createRedactionTracker();
      scrubUrlOrQueryString(url, 0, tracker);
      if (tracker.removed.size > 0 || tracker.collectionOverflowed) {
        const secrets = new Set<string>();
        let totalBytes = 0;
        let overflowed = Boolean(tracker.collectionOverflowed);
        for (const secret of tracker.removed) {
          if (secret.length >= 1 && secrets.size < 512 && totalBytes + secret.length <= 65536) {
            secrets.add(secret);
            totalBytes += secret.length;
          } else if (secret.length >= 1) {
            overflowed = true;
          }
        }
        if (secrets.size > 0 || overflowed) {
          if (seededUrlSecrets.size >= 32) {
            const oldestKey = seededUrlSecrets.keys().next().value;
            if (oldestKey !== undefined) {
              const oldestEntry = seededUrlSecrets.get(oldestKey);
              if (oldestEntry && breadcrumbSeq < oldestEntry.expiresAtSeq) {
                evictedSeedOverflowUntilSeq = Math.max(
                  evictedSeedOverflowUntilSeq,
                  oldestEntry.expiresAtSeq,
                );
              }
              seededUrlSecrets.delete(oldestKey);
            }
          }
          seededUrlSecrets.set(url, {
            secrets,
            overflowed,
            expiresAtSeq: breadcrumbSeq + maxTrackedBreadcrumbs,
          });
        }
      }
    },
    scrubBreadcrumb: (breadcrumb, sharedTracker) => {
      const retained = collectRetainedSecrets();
      const validShared =
        sharedTracker &&
        typeof sharedTracker === "object" &&
        sharedTracker.removed instanceof Set &&
        typeof sharedTracker.wholeValueRedacted === "boolean"
          ? sharedTracker
          : undefined;
      if (validShared) {
        initializeTrackerBytes(validShared, MAX_SCOPED_RETAINED_SECRETS, MAX_SCOPED_RETAINED_BYTES);
      }
      const retentionOverflowedBefore = hasRetentionOverflow();
      const initialSharedOverflowed = Boolean(validShared?.collectionOverflowed);
      const currentTracker: TelemetryRedactionTracker = {
        removed: new Set<string>(),
        totalSecretBytes: 0,
        wholeValueRedacted: validShared?.wholeValueRedacted ?? false,
        collectionOverflowed: false,
      };
      let result: typeof breadcrumb;
      let preloadOverflowed = false;
      if (retained.size > 0 || (validShared && validShared.removed.size > 0)) {
        const localMatchedRetained = new Set<string>();
        const preTracker: TelemetryRedactionTracker = {
          removed: new Set<string>(),
          totalSecretBytes: 0,
          wholeValueRedacted: validShared?.wholeValueRedacted ?? false,
          collectionOverflowed: false,
          matched: localMatchedRetained,
        };
        for (const secret of retained) {
          if (
            !addTrackedSecret(
              preTracker,
              secret,
              MAX_SCOPED_RETAINED_SECRETS,
              MAX_SCOPED_RETAINED_BYTES,
            )
          ) {
            preloadOverflowed = true;
            break;
          }
        }
        if (validShared && !preTracker.collectionOverflowed) {
          for (const secret of validShared.removed) {
            if (
              !addTrackedSecret(
                preTracker,
                secret,
                MAX_SCOPED_RETAINED_SECRETS,
                MAX_SCOPED_RETAINED_BYTES,
              )
            ) {
              preloadOverflowed = true;
              break;
            }
          }
        }
        localMatchedRetained.clear();
        preTracker.collectionOverflowed = false;
        preTracker.preloadedSecretCount = preTracker.removed.size;
        preTracker.preloadedSecretBytes = preTracker.totalSecretBytes ?? 0;
        result = scrubSentryBreadcrumb(breadcrumb, preTracker);
        for (const secret of preTracker.removed) {
          if (!retained.has(secret) || localMatchedRetained.has(secret)) {
            if (!addTrackedSecret(currentTracker, secret)) {
              break;
            }
          }
        }
        if (preTracker.wholeValueRedacted) {
          currentTracker.wholeValueRedacted = true;
        }
        if (preTracker.collectionOverflowed) {
          currentTracker.collectionOverflowed = true;
        }
      } else {
        result = scrubSentryBreadcrumb(breadcrumb, currentTracker);
      }
      if (initialSharedOverflowed || preloadOverflowed) {
        currentTracker.collectionOverflowed = true;
      }
      if (validShared) {
        for (const secret of retained) {
          if (
            !addTrackedSecret(
              validShared,
              secret,
              MAX_SCOPED_RETAINED_SECRETS,
              MAX_SCOPED_RETAINED_BYTES,
            )
          ) {
            break;
          }
        }
        for (const secret of currentTracker.removed) {
          if (
            !addTrackedSecret(
              validShared,
              secret,
              MAX_SCOPED_RETAINED_SECRETS,
              MAX_SCOPED_RETAINED_BYTES,
            )
          ) {
            break;
          }
        }
        if (currentTracker.wholeValueRedacted) {
          validShared.wholeValueRedacted = true;
        }
        if (currentTracker.collectionOverflowed) {
          validShared.collectionOverflowed = true;
        }
      }
      recordBreadcrumbSecrets(currentTracker.removed, Boolean(currentTracker.collectionOverflowed));
      if (
        retentionOverflowedBefore ||
        hasRetentionOverflow() ||
        currentTracker.collectionOverflowed
      ) {
        return failClosedSentryBreadcrumb(result);
      }
      return result;
    },
    scrubEvent: (event, sharedTracker) => {
      const tracker = mergeSharedTracker(sharedTracker);
      const scrubbed = scrubSentryEvent(event, tracker);
      if (!hasRetentionOverflow() && !tracker.collectionOverflowed) {
        return scrubbed;
      }
      return failClosedSentryEvent(scrubbed);
    },
    scrubLog: (log, sharedTracker) => {
      const tracker = mergeSharedTracker(sharedTracker);
      const scrubbed = scrubSentryLog(log, tracker);
      if (!hasRetentionOverflow() && !tracker.collectionOverflowed) {
        return scrubbed;
      }
      return failClosedSentryLog(scrubbed);
    },
    scrubSpan: (span, sharedTracker, extraUrls) => {
      const tracker = mergeSharedTracker(sharedTracker);
      if (extraUrls && extraUrls.length > 0) {
        for (const url of extraUrls) {
          if (url) {
            scrubUrlOrQueryString(url, 0, tracker);
          }
        }
      }
      const scrubbed = scrubSentrySpan(span, tracker);
      if (!hasRetentionOverflow() && !tracker.collectionOverflowed) {
        return scrubbed;
      }
      return failClosedSentrySpan(scrubbed);
    },
  };
}
