import { z } from "zod";

export const AUTH_NONCE_TTL_SECONDS = 60;
export const AUTH_CHALLENGE_RATE_LIMIT_WINDOW_SECONDS = 60;
export const AUTH_CHALLENGE_NONCE_RATE_LIMIT = 30;
export const AUTH_CHALLENGE_REGISTER_KEY_WINDOW_SECONDS = 3_600;
export const AUTH_CHALLENGE_REGISTER_KEY_RATE_LIMIT = 5;
export const PIN_UPDATE_LOCK_SECONDS = 86_400;
export const CONNECTION_RATE_LIMIT_WINDOW_SECONDS = 86_400;
export const CONNECTION_RATE_LIMIT_NEW_ACCOUNT = 10;
export const CONNECTION_RATE_LIMIT_VERIFIED_LOCAL = 25;
export const MAP_QUERY_RATE_LIMIT_WINDOW_SECONDS = 60;
export const MAP_QUERY_AUTH_RATE_LIMIT = 30;
export const MAP_QUERY_WEB_ANON_RATE_LIMIT = 10;
export const SMS_OTP_RATE_LIMIT_WINDOW_SECONDS = 3_600;
export const SMS_OTP_RATE_LIMIT_PER_PHONE = 3;
export const SMS_OTP_RATE_LIMIT_PER_DEVICE = 3;
export const BLURRED_PREVIEW_RATE_LIMIT = 10;
export const GPS_HEARTBEAT_RATE_LIMIT_PER_HOUR = 12;
export const GPS_HEARTBEAT_RATE_LIMIT_WINDOW_SECONDS = 3_600;
export const WAITLIST_RATE_LIMIT_PER_HOUR = 5;
export const WAITLIST_RATE_LIMIT_WINDOW_SECONDS = 3_600;
export const MAX_CURRENT_RADIUS_METERS = 40_233;
export const MAX_HOMETOWN_RADIUS_METERS = 80_467;

export const AGE_BRACKETS = ["20s", "30s", "40s", "50s", "60_plus"] as const;
export const LIFE_STAGES = [
  "solo_student",
  "couple",
  "family_young_kids",
  "family_teens",
  "empty_nester_senior",
] as const;

export const AgeBracketSchema = z.enum(AGE_BRACKETS);
export const LifeStageSchema = z.enum(LIFE_STAGES);

export const InviteCodeSchema = z
  .string()
  .trim()
  .regex(
    /^[a-zA-Z0-9_-]{6,32}$/,
    "Invite code must be 6-32 alphanumeric, hyphen, or underscore characters",
  );

export const PhoneE164Schema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{6,14}$/, "Phone number must be valid E.164 format");

export const CONNECTION_RELATIONSHIP_TYPES = ["neighbor_intro", "known_friend"] as const;
export const ConnectionRelationshipTypeSchema = z.enum(CONNECTION_RELATIONSHIP_TYPES);
export type ConnectionRelationshipType = z.infer<typeof ConnectionRelationshipTypeSchema>;

export const ICEBREAKER_MAX_LENGTH = 140;
export const ICEBREAKER_URL_REGEX = /(https?:\/\/|(^|[^a-z0-9])(wa|t)\.me)/i;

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
  .max(512)
  .refine((url) => url.startsWith("https://"), {
    message: "avatarUrl must use https://",
  });

const SafeFirstNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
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
  .max(80)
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
  interests: z.array(SafeInterestItemSchema).max(5).default([]),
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
  interests: z.array(SafeInterestItemSchema).max(5).default([]),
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

export const WAITLIST_TARGET_METROS = [
  "Austin, TX",
  "Dallas-Fort Worth, TX",
  "Houston, TX",
  "Other",
] as const;
export const WaitlistMetroSchema = z.enum(WAITLIST_TARGET_METROS);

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

export function canonicalizeAttestationPayload(payload: unknown): string {
  return JSON.stringify(canonicalizeValue(payload));
}

export const DeleteAccountRequestSchema = z
  .object({
    appleRefreshToken: z.string().trim().min(1).max(4096).optional(),
    appleAuthorizationCode: z.string().trim().min(1).max(4096).optional(),
  })
  .strict();
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;

export const COMMUNITY_PIN_CATEGORIES = [
  "grocery",
  "temple",
  "garba_venue",
  "restaurant_sweets",
  "doctor_clinic",
  "cultural_org",
] as const;

export const COMMUNITY_PIN_DAILY_LIMIT = 5;
export const COMMUNITY_PIN_WINDOW_SECONDS = 86_400;

export const CreateCommunityPinRequestSchema = z.object({
  attestation: AttestationPayloadSchema,
  name: z
    .string()
    .trim()
    .min(2, "Spot name must be at least 2 characters.")
    .max(80, "Spot name must be under 80 characters.")
    .refine((text) => !text.includes("\u0000"), "Spot name contains invalid characters."),
  category: z.enum(COMMUNITY_PIN_CATEGORIES),
  neighborhoodName: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((text) => !text.includes("\u0000"), "Neighborhood contains invalid characters.")
    .optional(),
  addressLine: z
    .string()
    .trim()
    .max(120)
    .refine((text) => !text.includes("\u0000"), "Address contains invalid characters.")
    .optional(),
  notes: z
    .string()
    .trim()
    .min(10, "Share a helpful tip (10-240 characters).")
    .max(240, "Keep spot tips under 240 characters.")
    .refine((text) => !text.includes("\u0000"), "Spot tips cannot contain null characters.")
    .refine((text) => !ICEBREAKER_URL_REGEX.test(text), {
      message: "Links (http, wa.me, t.me) are not allowed in community spot tips.",
    })
    .refine((text) => !hasBlockedPhoneNumber(text), {
      message: "Phone numbers are not allowed in community spot tips.",
    }),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});
export type CreateCommunityPinRequest = z.infer<typeof CreateCommunityPinRequestSchema>;

export const WebCommunityPinsQuerySchema = z.object({
  category: z.enum(COMMUNITY_PIN_CATEGORIES).optional(),
});
export type WebCommunityPinsQuery = z.infer<typeof WebCommunityPinsQuerySchema>;
