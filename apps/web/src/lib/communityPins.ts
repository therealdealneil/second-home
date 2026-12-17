import {
  mapWebCommunityPinRowToPin,
  WebCommunityPinsResponseSchema,
  type CommunityPin,
  type CommunityPinCategory,
} from "@second-home/shared";
import { SAMPLE_COMMUNITY_PINS } from "./sampleCommunityPins";

export type CommunityPinsFetchResult = {
  pins: CommunityPin[];
  source: "live" | "preview";
  error?: string;
  rateLimited?: boolean;
};

export type FetchWebCommunityPinsOptions = {
  category?: CommunityPinCategory;
  clientIp?: string;
  proxySecret?: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  fetchImpl?: typeof fetch;
};

/**
 * Fetches read-only "Taste of Home" community pins from `web-community-pins`
 * when Supabase is configured, or falls back to static preview spots in
 * unconfigured local environments. Never falls back on live errors or 429s.
 */
export async function fetchWebCommunityPins(
  options: FetchWebCommunityPinsOptions = {},
): Promise<CommunityPinsFetchResult> {
  const supabaseUrl = (options.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const supabaseKey = (
    options.supabasePublishableKey ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    ""
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    const pins = options.category
      ? SAMPLE_COMMUNITY_PINS.filter((pin) => pin.category === options.category)
      : [...SAMPLE_COMMUNITY_PINS];
    return {
      pins,
      source: "preview",
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const proxySecret = (
    options.proxySecret ??
    (typeof window === "undefined" ? process.env.WEB_PROXY_RATE_LIMIT_SECRET : undefined) ??
    ""
  ).trim();
  const clientIp = (options.clientIp ?? "").trim();

  try {
    const endpoint = new URL(`${supabaseUrl}/functions/v1/web-community-pins`);
    if (options.category) {
      endpoint.searchParams.set("category", options.category);
    }

    const headers: Record<string, string> = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    };
    if (typeof window === "undefined" && proxySecret && clientIp) {
      headers["x-secondhome-proxy-secret"] = proxySecret;
      headers["x-secondhome-client-ip"] = clientIp;
    }

    const response = await fetchImpl(endpoint.toString(), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 60 },
    });

    if (response.status === 429) {
      return {
        pins: [],
        source: "live",
        rateLimited: true,
        error: "Too many spot requests. Please wait a moment and try again.",
      };
    }

    if (!response.ok) {
      return {
        pins: [],
        source: "live",
        error: "Unable to load community spots right now.",
      };
    }

    const rawBody: unknown = await response.json();
    const parsed = WebCommunityPinsResponseSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        pins: [],
        source: "live",
        error: "Received an unexpected community spots format.",
      };
    }

    return {
      pins: parsed.data.pins.map(mapWebCommunityPinRowToPin),
      source: "live",
    };
  } catch {
    return {
      pins: [],
      source: "live",
      error: "Unable to reach the community spots service.",
    };
  }
}
