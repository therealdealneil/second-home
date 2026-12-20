import { z } from "zod";
import { getGujaratLocationById, GujaratLocationSchema } from "./locations";
import {
  buildOriginDeepLinkUrl,
  DEFAULT_APP_ORIGIN,
  DiscoveryRadiusMilesSchema,
  OriginMatchModeSchema,
} from "./navigation";

export const HOMETOWN_CARD_FORMATS = ["group", "status"] as const;
export const HometownCardFormatSchema = z.enum(HOMETOWN_CARD_FORMATS);
export type HometownCardFormat = z.infer<typeof HometownCardFormatSchema>;

const BaseShareUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((url) => url.startsWith("https://") || url.startsWith("http://"), {
    message: "Base URL must use http:// or https://",
  })
  .refine((url) => !url.includes("?") && !url.includes("#"), {
    message: "Base URL must not include query strings or fragments",
  });

export const HometownCardInputSchema = z.object({
  origin: GujaratLocationSchema.nullable().default(null),
  originMode: OriginMatchModeSchema.default("exact_town"),
  householdCount: z.number().int().min(0).max(10_000),
  neighborhoodLabel: z.string().trim().max(80).nullable().optional(),
  radiusMiles: DiscoveryRadiusMilesSchema.default(10),
  baseUrl: BaseShareUrlSchema.default(DEFAULT_APP_ORIGIN),
});

export type HometownCardInput = z.input<typeof HometownCardInputSchema>;

export type HometownCardModel = {
  headline: string;
  countLabel: string | null;
  corridorLabel: string;
  areaBadge: string;
  originLabel: string;
  shareUrl: string;
  displayUrl: string;
  whatsappShareText: string;
  whatsappShareUrl: string;
  dialogTitle: string;
};

function isGenericSanAntonioLabel(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return (
    normalized.length === 0 || normalized === "san antonio" || normalized === "greater san antonio"
  );
}

function buildHeadline(params: {
  originName: string | null;
  isExactOrigin: boolean;
  householdCount: number;
}): string {
  const { originName, isExactOrigin, householdCount } = params;
  if (isExactOrigin && originName) {
    if (householdCount >= 2) {
      return `${householdCount} households from ${originName} are near me in San Antonio`;
    }
    if (householdCount === 1) {
      return `1 household from ${originName} is near me in San Antonio`;
    }
    return `Connecting ${originName} families near me in San Antonio`;
  }

  if (householdCount >= 2) {
    return `${householdCount} Gujarati households are near me in San Antonio`;
  }
  if (householdCount === 1) {
    return "1 Gujarati household is near me in San Antonio";
  }
  return "Connecting Gujarati families in San Antonio";
}

/**
 * Builds a privacy-safe Hometown Card view model for F-15 sharing.
 *
 * Enforces k-anonymity on the area badge by generalizing to "Greater San Antonio"
 * whenever fewer than 2 matching households are present.
 */
export function buildHometownCardModel(input: HometownCardInput): HometownCardModel {
  const parsed = HometownCardInputSchema.parse(input);
  const { origin, originMode, householdCount, neighborhoodLabel, radiusMiles, baseUrl } = parsed;

  const isExactOrigin = originMode === "exact_town" && origin !== null;
  const headline = buildHeadline({
    originName: origin?.name ?? null,
    isExactOrigin,
    householdCount,
  });

  const countLabel = householdCount > 0 ? String(householdCount) : null;
  const originLabel = isExactOrigin && origin ? origin.name : "All Gujarat";
  const corridorLabel =
    isExactOrigin && origin
      ? `${origin.name}, Gujarat → San Antonio, TX`
      : "Gujarat → San Antonio, TX";

  const trimmedNeighborhood = neighborhoodLabel?.trim() ?? "";
  const canShowNeighborhood =
    householdCount >= 2 &&
    trimmedNeighborhood.length > 0 &&
    !isGenericSanAntonioLabel(trimmedNeighborhood);

  const areaBadge = canShowNeighborhood
    ? `Near ${trimmedNeighborhood} · within ${radiusMiles} mi`
    : `Greater San Antonio · within ${radiusMiles} mi`;

  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");
  const shareUrl =
    origin && getGujaratLocationById(origin.id)
      ? buildOriginDeepLinkUrl(origin.id, normalizedBaseUrl)
      : normalizedBaseUrl;
  const displayUrl = normalizedBaseUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

  const whatsappShareText = `Kem cho! ${headline}. See who's near you on Second Home: ${shareUrl}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(whatsappShareText)}`;

  return {
    headline,
    countLabel,
    corridorLabel,
    areaBadge,
    originLabel,
    shareUrl,
    displayUrl,
    whatsappShareText,
    whatsappShareUrl,
    dialogTitle: "Share your Second Home card",
  };
}

/**
 * Returns the `https://wa.me/?text=...` deep link for sharing a Hometown Card.
 */
export function buildHometownCardWhatsappUrl(
  model: Pick<HometownCardModel, "whatsappShareUrl">,
): string {
  return model.whatsappShareUrl;
}
