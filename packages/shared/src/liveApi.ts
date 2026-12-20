import { z } from "zod";
import {
  AccountStatusSchema,
  AgeBracketSchema,
  ConnectionStatusSchema,
  ICEBREAKER_MAX_LENGTH,
  LifeStageSchema,
} from "./enums";
import type { GujaratDistrict } from "./locations";
import type { BlurredPreviewResult, MatchedHouseholdPin, PublicHouseholdMember } from "./spatial";

const METERS_PER_MILE = 1609.344;

export const BlurredPreviewPinSchema = z.object({
  public_lat: z.number().finite().min(-90).max(90),
  public_lng: z.number().finite().min(-180).max(180),
  member_count: z.number().int().min(1),
});

export const BlurredPreviewResponseSchema = z.object({
  exactMatchCount: z.number().int().min(0),
  nearby2MiCount: z.number().int().min(0),
  totalCount: z.number().int().min(0),
  usedAllGujaratFallback: z.boolean(),
  effectiveRadiusMeters: z.number().finite().min(0),
  blurredPins: z.array(BlurredPreviewPinSchema),
});
export type BlurredPreviewResponse = z.infer<typeof BlurredPreviewResponseSchema>;

export const MapQueryMemberRowSchema = z.object({
  user_id: z.string().uuid(),
  first_name: z.string(),
  avatar_url: z.string().nullable().optional().default(null),
  age_bracket: AgeBracketSchema.nullable().optional().default(null),
  hometown_name: z.string(),
  hometown_district: z.string(),
  hometown_lat: z.number().finite().min(-90).max(90),
  hometown_lng: z.number().finite().min(-180).max(180),
  vouch_count: z.number().int().min(0).default(0),
  is_hometown_visit_verified: z.boolean().optional().default(false),
  interests: z.array(z.string()).default([]),
});

export const MapQueryHouseholdRowSchema = z.object({
  household_id: z.string().uuid(),
  display_label: z.string().nullable().optional().default(null),
  life_stage: LifeStageSchema.nullable().optional().default(null),
  neighborhood_name: z.string().nullable().optional().default(null),
  is_verified_local: z.boolean().default(false),
  public_lng: z.number().finite().min(-180).max(180),
  public_lat: z.number().finite().min(-90).max(90),
  distance_meters: z.number().finite().min(0),
  members: z.array(MapQueryMemberRowSchema).default([]),
});
export type MapQueryHouseholdRow = z.infer<typeof MapQueryHouseholdRowSchema>;

export const MapQueryResponseSchema = z.object({
  households: z.array(MapQueryHouseholdRowSchema),
  count: z.number().int().min(0),
});
export type MapQueryResponse = z.infer<typeof MapQueryResponseSchema>;

export const CreateHouseholdResponseSchema = z.object({
  householdId: z.string().uuid(),
  displayLabel: z.string().nullable(),
  lifeStage: LifeStageSchema.nullable(),
  neighborhoodName: z.string().nullable(),
  h3IndexRes7: z.string(),
  publicLat: z.number().finite(),
  publicLng: z.number().finite(),
  inviteCode: z.string().min(6),
  status: AccountStatusSchema,
  isVerifiedLocal: z.boolean(),
});
export type CreateHouseholdResponse = z.infer<typeof CreateHouseholdResponseSchema>;

export const JoinHouseholdResponseSchema = z.object({
  householdId: z.string().uuid(),
  displayLabel: z.string().nullable(),
  lifeStage: LifeStageSchema.nullable(),
  neighborhoodName: z.string().nullable(),
  h3IndexRes7: z.string(),
  publicLat: z.number().finite().nullable(),
  publicLng: z.number().finite().nullable(),
  status: AccountStatusSchema,
  isVerifiedLocal: z.boolean(),
});
export type JoinHouseholdResponse = z.infer<typeof JoinHouseholdResponseSchema>;

export const SendConnectionResponseSchema = z.object({
  connectionId: z.string().uuid(),
  recipientId: z.string().uuid(),
  status: z.literal("pending"),
  createdAt: z.string(),
});
export type SendConnectionResponse = z.infer<typeof SendConnectionResponseSchema>;

export const RespondConnectionRowSchema = z.object({
  connection_id: z.string().uuid(),
  status: ConnectionStatusSchema,
  responded_at: z.string().nullable(),
});
export type RespondConnectionRow = z.infer<typeof RespondConnectionRowSchema>;

export const WaitlistSignupResponseSchema = z.object({
  ok: z.literal(true),
  resolvedCity: z.string(),
});
export type WaitlistSignupResponse = z.infer<typeof WaitlistSignupResponseSchema>;

export const SendSmsOtpResponseSchema = z.object({
  sent: z.literal(true),
});
export type SendSmsOtpResponse = z.infer<typeof SendSmsOtpResponseSchema>;

export const GpsHeartbeatResponseSchema = z.object({
  recorded: z.boolean(),
  heartbeatType: z.enum(["san_antonio_local", "hometown_visit", "none"]),
  isVerifiedLocal: z.boolean(),
  isHometownVisitVerified: z.boolean(),
});
export type GpsHeartbeatResponse = z.infer<typeof GpsHeartbeatResponseSchema>;

export const FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS = 30 * 60 * 1000;

export function shouldSendForegroundHeartbeat(params: {
  lastSentAtMs: number | null;
  nowMs: number;
  minIntervalMs?: number;
}): boolean {
  const { lastSentAtMs, nowMs, minIntervalMs = FOREGROUND_HEARTBEAT_MIN_INTERVAL_MS } = params;
  if (lastSentAtMs === null || !Number.isFinite(lastSentAtMs)) {
    return true;
  }
  if (!Number.isFinite(nowMs) || nowMs < lastSentAtMs) {
    return true;
  }
  return nowMs - lastSentAtMs >= minIntervalMs;
}

export const AuthChallengeResponseSchema = z.object({
  nonce: z.string().trim().min(16).max(128),
});
export type AuthChallengeResponse = z.infer<typeof AuthChallengeResponseSchema>;

export const RegisterAppleKeyResponseSchema = z.object({
  registered: z.literal(true),
  keyId: z.string().trim().min(1),
});
export type RegisterAppleKeyResponse = z.infer<typeof RegisterAppleKeyResponseSchema>;

export const RawConnectionRowSchema = z.object({
  id: z.string().uuid(),
  requester_id: z.string().uuid(),
  recipient_id: z.string().uuid(),
  icebreaker_text: z.string().nullable(),
  status: ConnectionStatusSchema,
  created_at: z.string(),
  responded_at: z.string().nullable(),
});
export const RawConnectionRowsSchema = z.array(RawConnectionRowSchema);

export const CounterpartUserRowSchema = z.object({
  id: z.string().uuid(),
  household_id: z.string().uuid(),
  first_name: z.string(),
  hometown_name: z.string(),
  hometown_district: z.string(),
});
export const CounterpartUserRowsSchema = z.array(CounterpartUserRowSchema);
export const RespondConnectionRowsSchema = z.array(RespondConnectionRowSchema);

export const VouchForUserRowSchema = z.object({
  vouch_id: z.string().uuid(),
  vouched_user_id: z.string().uuid(),
  vouch_count: z.number().int().nonnegative(),
  already_vouched: z.boolean(),
});
export type VouchForUserRow = z.infer<typeof VouchForUserRowSchema>;
export const VouchForUserRowsSchema = z.array(VouchForUserRowSchema);

export const MyVouchRowSchema = z.object({
  vouched_user_id: z.string().uuid(),
});
export const MyVouchRowsSchema = z.array(MyVouchRowSchema);

export type SchemaParser<T> = {
  safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: unknown };
};

export const LiveConnectionRecordSchema = z.object({
  connectionId: z.string().uuid(),
  direction: z.enum(["incoming", "outgoing"]),
  counterpartUserId: z.string().uuid(),
  counterpartFirstName: z.string(),
  counterpartHometownName: z.string(),
  counterpartHometownDistrict: z.string(),
  counterpartHouseholdId: z.string().uuid(),
  status: ConnectionStatusSchema,
  icebreakerText: z.string().max(ICEBREAKER_MAX_LENGTH),
  createdAt: z.string(),
  respondedAt: z.string().nullable(),
});
export type LiveConnectionRecord = z.infer<typeof LiveConnectionRecordSchema>;

export const SafeUserProfileRowSchema = z.object({
  id: z.string().uuid(),
  household_id: z.string().uuid(),
  is_household_admin: z.boolean(),
  first_name: z.string(),
  age_bracket: AgeBracketSchema.nullable(),
  hometown_name: z.string(),
  hometown_district: z.string(),
  interests: z.array(z.string()),
  status: AccountStatusSchema,
  is_hometown_visit_verified: z.boolean().optional().default(false),
  whatsapp_alerts_opt_in: z.boolean(),
});
export type SafeUserProfileRow = z.infer<typeof SafeUserProfileRowSchema>;

export const SafeHouseholdRowSchema = z.object({
  id: z.string().uuid(),
  display_label: z.string().nullable(),
  life_stage: LifeStageSchema.nullable(),
  neighborhood_name: z.string().nullable(),
  is_verified_local: z.boolean(),
});
export type SafeHouseholdRow = z.infer<typeof SafeHouseholdRowSchema>;

export function mapRpcHouseholdToPin(
  row: MapQueryHouseholdRow,
  selectedOriginDistrict?: string | null,
): MatchedHouseholdPin {
  const members: PublicHouseholdMember[] = row.members.map((m) => ({
    userId: m.user_id,
    firstName: m.first_name,
    avatarUrl: m.avatar_url ?? null,
    ageBracket: m.age_bracket ?? null,
    hometownName: m.hometown_name,
    hometownDistrict: m.hometown_district as GujaratDistrict,
    hometownLat: m.hometown_lat,
    hometownLng: m.hometown_lng,
    vouchCount: m.vouch_count,
    isHometownVisitVerified: m.is_hometown_visit_verified,
    interests: m.interests,
  }));

  const matchesExactHometown =
    Boolean(selectedOriginDistrict) &&
    members.some((m) => m.hometownDistrict.toLowerCase() === selectedOriginDistrict!.toLowerCase());

  return {
    householdId: row.household_id,
    displayLabel: row.display_label?.trim() || `${members[0]?.firstName ?? "Neighbor"}'s Household`,
    lifeStage: row.life_stage ?? "couple",
    neighborhoodName: row.neighborhood_name?.trim() || "San Antonio",
    isVerifiedLocal: row.is_verified_local,
    publicLng: row.public_lng,
    publicLat: row.public_lat,
    members,
    distanceMeters: row.distance_meters,
    distanceMiles: row.distance_meters / METERS_PER_MILE,
    matchesExactHometown,
  };
}

export function mapBlurredPreviewResponseToResult(
  resp: BlurredPreviewResponse,
): BlurredPreviewResult {
  const activeRadiusMiles = Math.max(1, Math.round(resp.effectiveRadiusMeters / METERS_PER_MILE));
  const recommendedZoom = resp.usedAllGujaratFallback ? 10.6 : 11.4;

  const households: MatchedHouseholdPin[] = resp.blurredPins.map((pin, idx) => ({
    householdId: `preview_${idx}`,
    displayLabel: "Gujarati Household",
    lifeStage: "couple",
    neighborhoodName: "San Antonio",
    isVerifiedLocal: false,
    publicLat: pin.public_lat,
    publicLng: pin.public_lng,
    distanceMeters: 0,
    distanceMiles: 0,
    matchesExactHometown: !resp.usedAllGujaratFallback,
    members: [],
  }));

  return {
    scope: resp.usedAllGujaratFallback ? "all_gujarat_fallback" : "exact_hometown",
    fallbackTriggered: resp.usedAllGujaratFallback,
    activeRadiusMiles,
    recommendedZoom,
    households,
    exactMatchCount: resp.exactMatchCount,
    withinTwoMilesCount: resp.nearby2MiCount,
  };
}
