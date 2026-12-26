import {
  APP_URL_SCHEME,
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
    if (parsed.protocol !== "https:") {
      return null;
    }
    if (
      /(?:^|\.)apps\.apple\.com$/i.test(parsed.hostname) &&
      /\/id0+(?:[/?#]|$)/i.test(parsed.pathname)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Returns an app-launch URL that avoids iOS Safari same-domain Universal Link
 * suppression: when the browser's current host matches the handoff URL's host,
 * swaps between `getsecondhome.com` and `www.getsecondhome.com` (both associated
 * in `apps/mobile/app.json`), or falls back to the custom `secondhome://` scheme
 * for preview/localhost hosts.
 */
export function buildMobileAppLaunchUrl(handoffUrl: string, currentHostname?: string): string {
  try {
    const target = new URL(handoffUrl);
    const normalizedCurrent = currentHostname?.trim().toLowerCase();
    const targetHost = target.hostname.toLowerCase();

    if (!normalizedCurrent || normalizedCurrent !== targetHost) {
      return handoffUrl;
    }

    if (targetHost === "getsecondhome.com") {
      target.hostname = "www.getsecondhome.com";
      return target.toString();
    }
    if (targetHost === "www.getsecondhome.com") {
      target.hostname = "getsecondhome.com";
      return target.toString();
    }

    const cleanPath = target.pathname.replace(/^\/+/, "");
    return `${APP_URL_SCHEME}://${cleanPath}${target.search}`;
  } catch {
    return handoffUrl;
  }
}
