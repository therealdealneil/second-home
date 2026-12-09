import {
  aggregateWebH3DensityCells,
  WebH3DensityResponseSchema,
  type AggregatedH3Cell,
  type GujaratDistrict,
} from "@second-home/shared";
import { SAMPLE_WEB_H3_DENSITY_ROWS } from "./sampleH3Density";

export type H3DensityFetchResult = {
  cells: AggregatedH3Cell[];
  source: "live" | "preview";
  error?: string;
  rateLimited?: boolean;
};

export type FetchWebH3DensityOptions = {
  district?: GujaratDistrict;
  clientIp?: string;
  proxySecret?: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  fetchImpl?: typeof fetch;
};

/**
 * Fetches k-anonymous (`>= 2` households per H3 res-7 cell) density clusters
 * from the `web-h3-density` Edge Function when Supabase is configured, or falls
 * back to the static k-anonymous preview dataset in unconfigured environments.
 */
export async function fetchWebH3Density(
  options: FetchWebH3DensityOptions = {},
): Promise<H3DensityFetchResult> {
  const supabaseUrl = (options.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const supabaseKey = (
    options.supabasePublishableKey ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    ""
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    return {
      cells: aggregateWebH3DensityCells([...SAMPLE_WEB_H3_DENSITY_ROWS], options.district),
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
    const endpoint = new URL(`${supabaseUrl}/functions/v1/web-h3-density`);
    if (options.district) {
      endpoint.searchParams.set("district", options.district);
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
      next: { revalidate: 60 },
    });

    if (response.status === 429) {
      return {
        cells: [],
        source: "live",
        rateLimited: true,
        error: "Too many map requests. Please wait a moment and try again.",
      };
    }

    if (!response.ok) {
      return {
        cells: [],
        source: "live",
        error: "Unable to load live neighborhood clusters right now.",
      };
    }

    const rawBody: unknown = await response.json();
    const parsed = WebH3DensityResponseSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        cells: [],
        source: "live",
        error: "Received an unexpected neighborhood density format.",
      };
    }

    return {
      cells: aggregateWebH3DensityCells(
        parsed.data.cells,
        options.district,
        parsed.data.cell_totals,
      ),
      source: "live",
    };
  } catch {
    return {
      cells: [],
      source: "live",
      error: "Unable to reach the neighborhood density service.",
    };
  }
}
