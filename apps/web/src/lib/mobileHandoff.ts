import {
  buildOriginDeepLinkUrl,
  DEFAULT_APP_ORIGIN,
  getGujaratLocationById,
} from "@second-home/shared";

export type MobilePlatform = "ios" | "android" | "desktop";

/**
 * Validates a configured app origin URL; falls back to DEFAULT_APP_ORIGIN if invalid or unset.
 */
export function resolveAppOrigin(rawOrigin?: string): string {
  const candidate = (rawOrigin ?? "").trim().replace(/\/+$/, "");
  if (!candidate) {
    return DEFAULT_APP_ORIGIN;
  }
  try {
    const url = new URL(candidate);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.search && !url.hash) {
      return url.toString().replace(/\/+$/, "");
    }
  } catch {
    // Fall back to canonical origin
  }
  return DEFAULT_APP_ORIGIN;
}

/**
 * Builds the canonical Universal Link / App Link URL for mobile handoff,
 * encoding `?origin_id=<location_id>` when a valid Gujarat gazetteer location is selected.
 */
export function buildWebMobileHandoffUrl(
  originId: string | null | undefined,
  appOrigin?: string,
): string {
  const baseOrigin = resolveAppOrigin(appOrigin);
  if (originId && getGujaratLocationById(originId.trim())) {
    return buildOriginDeepLinkUrl(originId.trim(), baseOrigin);
  }
  return baseOrigin;
}

/**
 * Detects whether a browser User-Agent belongs to iOS, Android, or desktop.
 */
export function detectMobilePlatform(userAgent: string): MobilePlatform {
  const ua = userAgent.toLowerCase();
  if (/android/.test(ua)) {
    return "android";
  }
  if (/iphone|ipad|ipod/.test(ua)) {
    return "ios";
  }
  return "desktop";
}

/**
 * Validates an optional store URL (`https://` only). Returns null if unset or invalid.
 */
export function parseStoreUrl(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}
