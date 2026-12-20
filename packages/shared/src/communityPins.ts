import { z } from "zod";
import { ICEBREAKER_URL_REGEX, hasBlockedPhoneNumber } from "./discovery";
import {
  CommunityPinCategorySchema,
  CommunityPinReportReasonSchema,
  type CommunityPinCategory,
  type CommunityPinReportReason,
} from "./enums";

export const COMMUNITY_PIN_NAME_MIN = 2;
export const COMMUNITY_PIN_NAME_MAX = 80;
export const COMMUNITY_PIN_NEIGHBORHOOD_MIN = 2;
export const COMMUNITY_PIN_NEIGHBORHOOD_MAX = 80;
export const COMMUNITY_PIN_ADDRESS_MAX = 120;
export const COMMUNITY_PIN_NOTES_MIN = 10;
export const COMMUNITY_PIN_NOTES_MAX = 240;
export const COMMUNITY_PIN_REPORT_DETAILS_MAX = 300;
export const COMMUNITY_PIN_DAILY_LIMIT = 5;

export type CommunityPinCategoryMeta = {
  label: string;
  shortLabel: string;
  ionicon: string;
  color: string;
};

export const COMMUNITY_PIN_CATEGORY_META: Record<CommunityPinCategory, CommunityPinCategoryMeta> = {
  grocery: {
    label: "Gujarati Groceries",
    shortLabel: "Grocery",
    ionicon: "basket-outline",
    color: "#0F766E",
  },
  temple: {
    label: "Temples & Mandirs",
    shortLabel: "Temple",
    ionicon: "sparkles-outline",
    color: "#B45309",
  },
  garba_venue: {
    label: "Garba & Event Venues",
    shortLabel: "Garba",
    ionicon: "musical-notes-outline",
    color: "#BE123C",
  },
  restaurant_sweets: {
    label: "Food, Chai & Sweets",
    shortLabel: "Food",
    ionicon: "restaurant-outline",
    color: "#EA580C",
  },
  doctor_clinic: {
    label: "Doctors & Clinics",
    shortLabel: "Doctor",
    ionicon: "medkit-outline",
    color: "#0369A1",
  },
  cultural_org: {
    label: "Community & Cultural Orgs",
    shortLabel: "Cultural",
    ionicon: "people-outline",
    color: "#7C3AED",
  },
};

export const COMMUNITY_PIN_REPORT_REASON_OPTIONS: ReadonlyArray<{
  code: CommunityPinReportReason;
  label: string;
}> = [
  { code: "closed_or_moved", label: "Permanently closed or moved" },
  { code: "wrong_location", label: "Wrong map pin location" },
  { code: "spam", label: "Spam or unsolicited promotion" },
  { code: "inappropriate", label: "Inappropriate or misleading info" },
];

export const CommunityPinNotesSchema = z
  .string()
  .trim()
  .min(
    COMMUNITY_PIN_NOTES_MIN,
    `Share a helpful tip (${COMMUNITY_PIN_NOTES_MIN}-${COMMUNITY_PIN_NOTES_MAX} characters).`,
  )
  .max(COMMUNITY_PIN_NOTES_MAX, `Keep spot tips under ${COMMUNITY_PIN_NOTES_MAX} characters.`)
  .refine((text) => !text.includes("\u0000"), {
    message: "Spot tips cannot contain null characters.",
  })
  .refine((text) => !ICEBREAKER_URL_REGEX.test(text), {
    message: "Links (http, wa.me, t.me) are not allowed in community spot tips.",
  })
  .refine((text) => !hasBlockedPhoneNumber(text), {
    message: "Phone numbers are not allowed in community spot tips.",
  });

export function validateCommunityPinNotes(
  raw: string,
): { ok: true; text: string } | { ok: false; error: string } {
  const parsed = CommunityPinNotesSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid spot tip.",
    };
  }
  return { ok: true, text: parsed.data };
}

export const CreateCommunityPinPayloadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(COMMUNITY_PIN_NAME_MIN, `Spot name must be at least ${COMMUNITY_PIN_NAME_MIN} characters.`)
    .max(COMMUNITY_PIN_NAME_MAX, `Spot name must be under ${COMMUNITY_PIN_NAME_MAX} characters.`)
    .refine((text) => !text.includes("\u0000"), "Spot name contains invalid characters."),
  category: CommunityPinCategorySchema,
  neighborhoodName: z
    .string()
    .trim()
    .min(COMMUNITY_PIN_NEIGHBORHOOD_MIN)
    .max(COMMUNITY_PIN_NEIGHBORHOOD_MAX)
    .refine((text) => !text.includes("\u0000"), "Neighborhood contains invalid characters.")
    .optional(),
  addressLine: z
    .string()
    .trim()
    .max(
      COMMUNITY_PIN_ADDRESS_MAX,
      `Address must be under ${COMMUNITY_PIN_ADDRESS_MAX} characters.`,
    )
    .refine((text) => !text.includes("\u0000"), "Address contains invalid characters.")
    .optional(),
  notes: CommunityPinNotesSchema,
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});
export type CreateCommunityPinPayload = z.infer<typeof CreateCommunityPinPayloadSchema>;

export const CommunityPinSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  category: CommunityPinCategorySchema,
  neighborhoodName: z.string().min(1),
  addressLine: z.string().nullable(),
  notes: z.string().min(1),
  lat: z.number().finite(),
  lng: z.number().finite(),
  endorsementCount: z.number().int().min(0),
  createdByFirstName: z.string().optional(),
  createdByVerifiedLocal: z.boolean().optional(),
  viewerHasEndorsed: z.boolean().optional(),
  distanceMeters: z.number().finite().nullable().optional(),
  createdAt: z.string(),
});
export type CommunityPin = z.infer<typeof CommunityPinSchema>;

export const WebCommunityPinRowSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  category: CommunityPinCategorySchema,
  neighborhood_name: z.string().min(1),
  address_line: z.string().nullable(),
  notes: z.string().min(1),
  lat: z.number().finite(),
  lng: z.number().finite(),
  endorsement_count: z.number().int().min(0),
  created_at: z.string(),
});
export type WebCommunityPinRow = z.infer<typeof WebCommunityPinRowSchema>;

export const WebCommunityPinsResponseSchema = z.object({
  pins: z.array(WebCommunityPinRowSchema),
  count: z.number().int().min(0),
});
export type WebCommunityPinsResponse = z.infer<typeof WebCommunityPinsResponseSchema>;

export const RpcCommunityPinRowSchema = WebCommunityPinRowSchema.extend({
  created_by_first_name: z.string().min(1).optional(),
  created_by_verified_local: z.boolean().optional(),
  viewer_has_endorsed: z.boolean().optional(),
  distance_meters: z.number().finite().nullable().optional(),
});
export type RpcCommunityPinRow = z.infer<typeof RpcCommunityPinRowSchema>;

export const RpcCommunityPinRowsSchema = z.array(RpcCommunityPinRowSchema);
export const CreateCommunityPinResponseSchema = z.object({
  pin: WebCommunityPinRowSchema,
});

export const ToggleCommunityPinEndorsementResponseSchema = z.object({
  endorsed: z.boolean(),
  endorsement_count: z.number().int().min(0),
});
export type ToggleCommunityPinEndorsementResponse = z.infer<
  typeof ToggleCommunityPinEndorsementResponseSchema
>;

export const ReportCommunityPinSchema = z.object({
  pinId: z.string().uuid(),
  reasonCode: CommunityPinReportReasonSchema,
  details: z.string().trim().max(COMMUNITY_PIN_REPORT_DETAILS_MAX).optional(),
});
export type ReportCommunityPinPayload = z.infer<typeof ReportCommunityPinSchema>;

export function mapWebCommunityPinRowToPin(row: WebCommunityPinRow): CommunityPin {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    neighborhoodName: row.neighborhood_name,
    addressLine: row.address_line,
    notes: row.notes,
    lat: row.lat,
    lng: row.lng,
    endorsementCount: row.endorsement_count,
    createdAt: row.created_at,
  };
}

export function mapRpcCommunityPinRowToPin(row: RpcCommunityPinRow): CommunityPin {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    neighborhoodName: row.neighborhood_name,
    addressLine: row.address_line,
    notes: row.notes,
    lat: row.lat,
    lng: row.lng,
    endorsementCount: row.endorsement_count,
    createdByFirstName: row.created_by_first_name,
    createdByVerifiedLocal: row.created_by_verified_local,
    viewerHasEndorsed: row.viewer_has_endorsed,
    distanceMeters: row.distance_meters ?? null,
    createdAt: row.created_at,
  };
}

export type CommunityPinGeoJsonFeature = {
  type: "Feature";
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: {
    id: string;
    name: string;
    category: CommunityPinCategory;
    neighborhoodName: string;
    endorsementCount: number;
    color: string;
    shortLabel: string;
  };
};

export type CommunityPinGeoJsonCollection = {
  type: "FeatureCollection";
  features: CommunityPinGeoJsonFeature[];
};

export function communityPinsToGeoJson(
  pins: readonly CommunityPin[],
): CommunityPinGeoJsonCollection {
  return {
    type: "FeatureCollection",
    features: pins.map((pin) => {
      const meta = COMMUNITY_PIN_CATEGORY_META[pin.category];
      return {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [pin.lng, pin.lat],
        },
        properties: {
          id: pin.id,
          name: pin.name,
          category: pin.category,
          neighborhoodName: pin.neighborhoodName,
          endorsementCount: pin.endorsementCount,
          color: meta.color,
          shortLabel: meta.shortLabel,
        },
      };
    }),
  };
}
