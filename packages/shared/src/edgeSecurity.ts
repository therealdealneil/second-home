import { z } from "zod";
import {
  ICEBREAKER_URL_REGEX,
  PhoneE164Schema,
  ReportReasonCodeSchema,
  WaitlistMetroSchema,
  hasBlockedPhoneNumber,
  validateIcebreaker,
  validateKnownFriendNote,
} from "./discovery";
import {
  AVATAR_URL_MAX_LENGTH,
  AgeBracketSchema,
  ConnectionRelationshipTypeSchema,
  DISPLAY_LABEL_MAX_LENGTH,
  FIRST_NAME_MAX_LENGTH,
  LifeStageSchema,
  MAX_CURRENT_RADIUS_METERS,
  MAX_HOMETOWN_RADIUS_METERS,
  MAX_USER_INTERESTS,
} from "./enums";
import { InviteCodeSchema } from "./navigation";
import { haversineDistanceMeters, METERS_PER_MILE, type LatLng } from "./spatial";

export const AUTH_NONCE_TTL_SECONDS = 60;
export const AUTH_CHALLENGE_RATE_LIMIT_WINDOW_SECONDS = 60;
export const AUTH_CHALLENGE_NONCE_RATE_LIMIT = 30;
export const AUTH_CHALLENGE_REGISTER_KEY_WINDOW_SECONDS = 3_600;
export const AUTH_CHALLENGE_REGISTER_KEY_RATE_LIMIT = 5;
export const IMPOSSIBLE_TRAVEL_MAX_MPH = 600;
export const PIN_UPDATE_LOCK_SECONDS = 86_400; // 24 hours
export const HOUSEHOLD_JOIN_MAX_DISTANCE_METERS = MAX_CURRENT_RADIUS_METERS; // 25 mi (40,233 m)
export const CONNECTION_RATE_LIMIT_WINDOW_SECONDS = 86_400; // 24 hours
export const CONNECTION_RATE_LIMIT_NEW_ACCOUNT = 10;
export const CONNECTION_RATE_LIMIT_VERIFIED_LOCAL = 25;
export const MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS = 60; // 1 minute
export const MAP_QUERY_AUTH_RATE_LIMIT = 30;
export const MAP_QUERY_WEB_ANON_RATE_LIMIT = 10;
export const SMS_OTP_RATE_LIMIT_WINDOW_SECONDS = 3_600; // 1 hour
export const SMS_OTP_RATE_LIMIT_PER_PHONE = 3;
export const SMS_OTP_RATE_LIMIT_PER_DEVICE = 3;
export const GPS_MIN_DECIMAL_PLACES = 4;
export const GPS_MAX_ACCURACY_METERS = 5_000;
export const VERIFIED_LOCAL_MAX_DISTANCE_METERS = 24_140.16; // 15 miles
export const VERIFIED_LOCAL_MIN_SPAN_DAYS = 7;
export const VERIFIED_LOCAL_MIN_HEARTBEATS = 2;
export const HOMETOWN_VISIT_MAX_DISTANCE_METERS = 40_233.6; // 25 miles
export const VOUCH_UNLOCK_HOURS = 48;
export const AUTO_QUARANTINE_REPORT_THRESHOLD = 3;
export const AUTO_QUARANTINE_REPORT_WINDOW_DAYS = 30;
export const BLURRED_PREVIEW_RATE_LIMIT = 10; // per minute per IP
export const GPS_HEARTBEAT_RATE_LIMIT_PER_HOUR = 12;
export const GPS_HEARTBEAT_RATE_LIMIT_WINDOW_SECONDS = 3_600;
export const WAITLIST_RATE_LIMIT_PER_HOUR = 5;
export const WAITLIST_RATE_LIMIT_WINDOW_SECONDS = 3_600;

export const AttestationPlatformSchema = z.enum(["ios", "android"]);
export type AttestationPlatform = z.infer<typeof AttestationPlatformSchema>;

export const AttestationPayloadSchema = z.object({
  platform: AttestationPlatformSchema,
  nonce: z.string().trim().min(16).max(128),
  token: z.string().trim().min(1).max(16_384),
  keyId: z.string().trim().min(1).max(256).optional(),
  payloadHash: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{64}$/i, "payloadHash must be a 64-character hex SHA-256 digest"),
});
export type AttestationPayload = z.infer<typeof AttestationPayloadSchema>;

export const GpsFixInputSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().positive().max(100_000).optional(),
  mocked: z.boolean().optional(),
});
export type GpsFixInput = z.infer<typeof GpsFixInputSchema>;

const HttpsAvatarUrlSchema = z
  .string()
  .trim()
  .url()
  .max(AVATAR_URL_MAX_LENGTH)
  .refine((url) => url.startsWith("https://"), {
    message: "avatarUrl must use https://",
  });

const SafeFirstNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(FIRST_NAME_MAX_LENGTH)
  .refine((text) => !ICEBREAKER_URL_REGEX.test(text), {
    message: "Links are not allowed in firstName.",
  })
  .refine((text) => !hasBlockedPhoneNumber(text), {
    message: "Phone numbers are not allowed in firstName.",
  });

const SafeDisplayLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(DISPLAY_LABEL_MAX_LENGTH)
  .refine((text) => !ICEBREAKER_URL_REGEX.test(text), {
    message: "Links are not allowed in displayLabel.",
  })
  .refine((text) => !hasBlockedPhoneNumber(text), {
    message: "Phone numbers are not allowed in displayLabel.",
  });

const SafeInterestItemSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((text) => !ICEBREAKER_URL_REGEX.test(text), {
    message: "Links are not allowed in interests.",
  })
  .refine((text) => !hasBlockedPhoneNumber(text), {
    message: "Phone numbers are not allowed in interests.",
  });

export const CreateHouseholdRequestSchema = z.object({
  attestation: AttestationPayloadSchema,
  gps: GpsFixInputSchema,
  hometownLocationId: z.string().trim().min(1).max(128),
  firstName: SafeFirstNameSchema,
  avatarUrl: HttpsAvatarUrlSchema.nullable().optional(),
  displayLabel: SafeDisplayLabelSchema.nullable().optional(),
  ageBracket: AgeBracketSchema.nullable().optional(),
  lifeStage: LifeStageSchema.nullable().optional(),
  interests: z.array(SafeInterestItemSchema).max(MAX_USER_INTERESTS).default([]),
  whatsappAlertsOptIn: z.boolean().default(false),
});
export type CreateHouseholdRequest = z.infer<typeof CreateHouseholdRequestSchema>;

export const UpdateHouseholdLocationRequestSchema = z.object({
  attestation: AttestationPayloadSchema,
  gps: GpsFixInputSchema,
});
export type UpdateHouseholdLocationRequest = z.infer<typeof UpdateHouseholdLocationRequestSchema>;

export const JoinHouseholdRequestSchema = z.object({
  attestation: AttestationPayloadSchema,
  gps: GpsFixInputSchema,
  inviteCode: InviteCodeSchema,
  hometownLocationId: z.string().trim().min(1).max(128),
  firstName: SafeFirstNameSchema,
  avatarUrl: HttpsAvatarUrlSchema.nullable().optional(),
  ageBracket: AgeBracketSchema.nullable().optional(),
  interests: z.array(SafeInterestItemSchema).max(MAX_USER_INTERESTS).default([]),
  whatsappAlertsOptIn: z.boolean().default(false),
});
export type JoinHouseholdRequest = z.infer<typeof JoinHouseholdRequestSchema>;

export const SendConnectionRequestSchema = z
  .object({
    attestation: AttestationPayloadSchema,
    recipientId: z.string().uuid(),
    relationshipType: ConnectionRelationshipTypeSchema.default("neighbor_intro"),
    icebreakerText: z.string().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const raw = data.icebreakerText ?? "";
    if (data.relationshipType === "known_friend") {
      const checked = validateKnownFriendNote(raw);
      if (!checked.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["icebreakerText"],
          message: checked.error,
        });
      }
      return;
    }
    const checked = validateIcebreaker(raw);
    if (!checked.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["icebreakerText"],
        message: checked.error,
      });
    }
  });
export type SendConnectionRequest = z.infer<typeof SendConnectionRequestSchema>;

export const MapQueryRequestSchema = z
  .object({
    currentLng: z.number().finite().min(-180).max(180),
    currentLat: z.number().finite().min(-90).max(90),
    currentRadiusMeters: z.number().finite().min(0),
    hometownLng: z.number().finite().min(-180).max(180).nullable().optional(),
    hometownLat: z.number().finite().min(-90).max(90).nullable().optional(),
    hometownRadiusMeters: z.number().finite().min(0).nullable().optional(),
    ageBrackets: z.array(AgeBracketSchema).max(5).nullable().optional(),
    lifeStages: z.array(LifeStageSchema).max(5).nullable().optional(),
  })
  .refine(
    (data) =>
      data.hometownRadiusMeters === null ||
      data.hometownRadiusMeters === undefined ||
      (data.hometownLng !== null &&
        data.hometownLng !== undefined &&
        data.hometownLat !== null &&
        data.hometownLat !== undefined),
    {
      message: "hometownLng and hometownLat are required when hometownRadiusMeters is set.",
    },
  );
export type MapQueryRequest = z.infer<typeof MapQueryRequestSchema>;

export const WebH3DensityQuerySchema = z.object({
  district: z.string().trim().min(1).max(80).optional(),
});
export type WebH3DensityQuery = z.infer<typeof WebH3DensityQuerySchema>;

export const SendSmsOtpRequestSchema = z.object({
  attestation: AttestationPayloadSchema,
  phone: PhoneE164Schema,
});
export type SendSmsOtpRequest = z.infer<typeof SendSmsOtpRequestSchema>;

export const BlurredPreviewRequestSchema = z
  .object({
    currentLng: z.number().finite().min(-180).max(180),
    currentLat: z.number().finite().min(-90).max(90),
    currentRadiusMeters: z.number().finite().min(0).default(16_093.44),
    hometownLocationId: z.string().trim().min(1).max(128).optional(),
    hometownLng: z.number().finite().min(-180).max(180).nullable().optional(),
    hometownLat: z.number().finite().min(-90).max(90).nullable().optional(),
    hometownRadiusMeters: z.number().finite().min(0).nullable().optional(),
  })
  .refine(
    (data) =>
      data.hometownRadiusMeters === null ||
      data.hometownRadiusMeters === undefined ||
      Boolean(data.hometownLocationId) ||
      (data.hometownLng !== null &&
        data.hometownLng !== undefined &&
        data.hometownLat !== null &&
        data.hometownLat !== undefined),
    {
      message:
        "hometownLocationId or hometownLng/hometownLat are required when hometownRadiusMeters is set.",
    },
  );
export type BlurredPreviewRequest = z.infer<typeof BlurredPreviewRequestSchema>;

export const GpsHeartbeatRequestSchema = z.object({
  attestation: AttestationPayloadSchema,
  gps: GpsFixInputSchema,
});
export type GpsHeartbeatRequest = z.infer<typeof GpsHeartbeatRequestSchema>;

const WaitlistEmailSchema = z.string().email();

function isValidWaitlistContactInput(value: string): boolean {
  if (WaitlistEmailSchema.safeParse(value).success) {
    return true;
  }
  const digits = value.replace(/\D/g, "");
  return /^[0-9+\-().\s]+$/.test(value) && digits.length >= 10 && digits.length <= 15;
}

export const WaitlistSignupRequestSchema = z
  .object({
    metro: WaitlistMetroSchema,
    customCity: z.string().trim().max(80).optional(),
    contact: z
      .string()
      .trim()
      .min(1, "Enter an email address or 10-15 digit phone number.")
      .max(120, "Contact info is too long.")
      .refine(isValidWaitlistContactInput, {
        message: "Enter a valid email address or 10-15 digit phone number.",
      }),
    source: z.enum(["mobile", "web"]).default("mobile"),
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
export type WaitlistSignupRequest = z.infer<typeof WaitlistSignupRequestSchema>;

export const RespondConnectionRequestSchema = z.object({
  connectionId: z.string().uuid(),
  action: z.enum(["accept", "decline"]),
});
export type RespondConnectionRequest = z.infer<typeof RespondConnectionRequestSchema>;

export const ReportUserRequestSchema = z.object({
  reportedUserId: z.string().uuid(),
  reasonCode: ReportReasonCodeSchema,
  details: z.string().trim().max(500).nullable().optional(),
});
export type ReportUserRequest = z.infer<typeof ReportUserRequestSchema>;

/**
 * Counts significant decimal places in a finite number (handles scientific notation).
 */
export function countDecimalPlaces(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const str = value.toString().toLowerCase();
  const expParts = str.split("e");
  const mantissa = expParts[0] ?? str;
  const exponent = expParts[1] ? Number.parseInt(expParts[1], 10) : 0;
  const dotIndex = mantissa.indexOf(".");
  const fracDigits = dotIndex === -1 ? 0 : mantissa.length - dotIndex - 1;
  return Math.max(0, fracDigits - exponent);
}

/**
 * Flags synthetic or coarse coordinates (< 4 decimal places) or missing/implausible
 * horizontal GPS accuracy metadata (docs/04 Layer 2).
 */
export function detectCoordinatePrecisionAnomaly(gps: {
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
}): { anomalous: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (!Number.isFinite(gps.lat) || !Number.isFinite(gps.lng)) {
    reasons.push("non_finite_coordinates");
    return { anomalous: true, reasons };
  }

  if (countDecimalPlaces(gps.lat) < GPS_MIN_DECIMAL_PLACES) {
    reasons.push("low_lat_precision");
  }
  if (countDecimalPlaces(gps.lng) < GPS_MIN_DECIMAL_PLACES) {
    reasons.push("low_lng_precision");
  }

  if (
    gps.accuracyMeters === undefined ||
    gps.accuracyMeters === null ||
    !Number.isFinite(gps.accuracyMeters) ||
    gps.accuracyMeters <= 0 ||
    gps.accuracyMeters > GPS_MAX_ACCURACY_METERS
  ) {
    reasons.push("invalid_or_missing_accuracy");
  }

  return {
    anomalous: reasons.length > 0,
    reasons,
  };
}

/**
 * Evaluates consecutive GPS pings for Impossible Travel (> 600 mph) per docs/04 Layer 2.
 */
export function evaluateImpossibleTravel(
  previous: { lat: number; lng: number; timestampMs: number },
  current: { lat: number; lng: number; timestampMs: number },
): {
  impossible: boolean;
  speedMph: number;
  distanceMiles: number;
  elapsedSeconds: number;
} {
  const distanceMeters = haversineDistanceMeters(
    { lat: previous.lat, lng: previous.lng },
    { lat: current.lat, lng: current.lng },
  );
  const distanceMiles = distanceMeters / METERS_PER_MILE;
  const elapsedSeconds = (current.timestampMs - previous.timestampMs) / 1000;

  if (elapsedSeconds <= 0) {
    const impossible = distanceMiles > 1;
    return {
      impossible,
      speedMph: impossible ? Infinity : 0,
      distanceMiles,
      elapsedSeconds,
    };
  }

  const speedMph = (distanceMiles / elapsedSeconds) * 3600;
  return {
    impossible: speedMph > IMPOSSIBLE_TRAVEL_MAX_MPH,
    speedMph,
    distanceMiles,
    elapsedSeconds,
  };
}

/**
 * Enforces the 25-mile proximity check when joining an existing household via invite_code.
 */
export function isWithinHouseholdJoinProximity(
  joiner: LatLng,
  householdExact: LatLng,
): { withinProximity: boolean; distanceMeters: number } {
  const distanceMeters = haversineDistanceMeters(joiner, householdExact);
  return {
    withinProximity: distanceMeters <= HOUSEHOLD_JOIN_MAX_DISTANCE_METERS,
    distanceMeters,
  };
}

/**
 * Outbound connection request rate limit per 24h window (docs/04 Layer 3).
 */
export function getOutboundConnectionLimit(params: { isVerifiedLocal: boolean }): number {
  return params.isVerifiedLocal
    ? CONNECTION_RATE_LIMIT_VERIFIED_LOCAL
    : CONNECTION_RATE_LIMIT_NEW_ACCOUNT;
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const entry = record[key];
    if (entry !== undefined) {
      sorted[key] = canonicalizeValue(entry);
    }
  }
  return sorted;
}

/**
 * Clamps spatial query radii to the anti-scraping ceilings in docs/04 Layer 3:
 * 25 miles (40,233 m) current location and 50 miles (80,467 m) hometown.
 */
export function clampMapQueryRadii(input: {
  currentRadiusMeters: number;
  hometownRadiusMeters?: number | null;
}): {
  currentRadiusMeters: number;
  hometownRadiusMeters: number | null;
} {
  const currentRadiusMeters = Math.min(
    Math.max(Number.isFinite(input.currentRadiusMeters) ? input.currentRadiusMeters : 0, 0),
    MAX_CURRENT_RADIUS_METERS,
  );
  const hometownRadiusMeters =
    input.hometownRadiusMeters === null || input.hometownRadiusMeters === undefined
      ? null
      : Math.min(
          Math.max(Number.isFinite(input.hometownRadiusMeters) ? input.hometownRadiusMeters : 0, 0),
          MAX_HOMETOWN_RADIUS_METERS,
        );

  return { currentRadiusMeters, hometownRadiusMeters };
}

/**
 * Produces a deterministic JSON representation with sorted object keys so mobile
 * clients and Edge Functions compute identical SHA-256 payload hashes.
 */
export function canonicalizeAttestationPayload(payload: unknown): string {
  return JSON.stringify(canonicalizeValue(payload));
}

/**
 * Vouching unlocks 48 hours after mutual connection acceptance (docs/04 Layer 4).
 */
export function isEligibleForVouch(acceptedAtMs: number, nowMs: number): boolean {
  if (!Number.isFinite(acceptedAtMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return nowMs - acceptedAtMs >= VOUCH_UNLOCK_HOURS * 3_600 * 1000;
}

export type VouchEligibility = {
  eligible: boolean;
  remainingMs: number;
  remainingHours: number;
};

/**
 * Computes whether a connection's `respondedAt` ISO timestamp has crossed the
 * 48-hour post-acceptance vouching gate, plus remaining wait time if locked.
 */
export function getVouchEligibility(
  respondedAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): VouchEligibility {
  const unlockDurationMs = VOUCH_UNLOCK_HOURS * 3_600 * 1000;
  if (!respondedAtIso || !Number.isFinite(nowMs)) {
    return {
      eligible: false,
      remainingMs: unlockDurationMs,
      remainingHours: VOUCH_UNLOCK_HOURS,
    };
  }
  const acceptedAtMs = Date.parse(respondedAtIso);
  if (!Number.isFinite(acceptedAtMs)) {
    return {
      eligible: false,
      remainingMs: unlockDurationMs,
      remainingHours: VOUCH_UNLOCK_HOURS,
    };
  }
  const remainingMs = Math.max(0, acceptedAtMs + unlockDurationMs - nowMs);
  return {
    eligible: isEligibleForVouch(acceptedAtMs, nowMs),
    remainingMs,
    remainingHours: remainingMs === 0 ? 0 : Math.ceil(remainingMs / 3_600_000),
  };
}

export type VouchCandidateConnection = {
  counterpartUserId: string;
  status: string;
  respondedAt: string | null;
};

/**
 * Returns accepted connections that have passed the 48-hour vouching gate and
 * have not yet been vouched or dismissed in the current session.
 */
export function getEligibleVouchCandidates<T extends VouchCandidateConnection>(
  connections: readonly T[],
  vouchedUserIds: readonly string[],
  dismissedUserIds: readonly string[] = [],
  nowMs: number = Date.now(),
): T[] {
  const vouchedSet = new Set(vouchedUserIds);
  const dismissedSet = new Set(dismissedUserIds);

  return connections
    .filter(
      (conn) =>
        conn.status === "accepted" &&
        !vouchedSet.has(conn.counterpartUserId) &&
        !dismissedSet.has(conn.counterpartUserId) &&
        getVouchEligibility(conn.respondedAt, nowMs).eligible,
    )
    .sort((a, b) => {
      const aMs = a.respondedAt ? Date.parse(a.respondedAt) : 0;
      const bMs = b.respondedAt ? Date.parse(b.respondedAt) : 0;
      return aMs - bMs;
    });
}

/**
 * Checks whether a San Antonio GPS heartbeat is within 15 miles of the household's exact location.
 */
export function isWithinVerifiedLocalRadius(
  point: LatLng,
  householdExact: LatLng,
): { withinRadius: boolean; distanceMeters: number } {
  const distanceMeters = haversineDistanceMeters(point, householdExact);
  return {
    withinRadius: distanceMeters <= VERIFIED_LOCAL_MAX_DISTANCE_METERS,
    distanceMeters,
  };
}

/**
 * Checks whether a GPS heartbeat is within 25 miles of the user's claimed Gujarat hometown.
 */
export function isWithinHometownVisitRadius(
  point: LatLng,
  hometown: LatLng,
): { withinRadius: boolean; distanceMeters: number } {
  const distanceMeters = haversineDistanceMeters(point, hometown);
  return {
    withinRadius: distanceMeters <= HOMETOWN_VISIT_MAX_DISTANCE_METERS,
    distanceMeters,
  };
}

/**
 * Normalizes a waitlist contact (lowercases emails, trims phone strings).
 */
export function normalizeWaitlistContact(contact: string): string {
  const trimmed = contact.trim();
  if (trimmed.includes("@")) {
    return trimmed.toLowerCase();
  }
  const digits = trimmed.replace(/\D/g, "");
  if (!trimmed.startsWith("+") && digits.length === 10) {
    return `+1${digits}`;
  }
  return `+${digits}`;
}

/**
 * Builds the canonical challenge string (`<nonce>:<lowercase_sha256_payload_hex>`)
 * signed by iOS App Attest assertions and hashed for Android Play Integrity.
 */
export function buildAttestationChallengeInput(nonce: string, payloadHash: string): string {
  return `${nonce}:${payloadHash.toLowerCase()}`;
}

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/**
 * Converts an even-length hexadecimal digest (e.g. SHA-256 hex) to unpadded base64url
 * without relying on Node `Buffer` or browser `btoa`.
 */
export function hexToBase64Url(hex: string): string {
  const normalized = hex.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length % 2 !== 0 || !/^[0-9a-f]+$/.test(normalized)) {
    throw new Error("Expected a non-empty even-length hexadecimal string.");
  }

  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < normalized.length; i += 2) {
    bytes[i / 2] = Number.parseInt(normalized.slice(i, i + 2), 16);
  }

  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    output += BASE64URL_ALPHABET[(triple >>> 18) & 0x3f];
    output += BASE64URL_ALPHABET[(triple >>> 12) & 0x3f];
    if (hasB1) {
      output += BASE64URL_ALPHABET[(triple >>> 6) & 0x3f];
    }
    if (hasB2) {
      output += BASE64URL_ALPHABET[triple & 0x3f];
    }
  }
  return output;
}
