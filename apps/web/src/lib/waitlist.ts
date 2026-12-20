import { WaitlistSignupResponseSchema, WaitlistSubmissionSchema } from "@second-home/shared";

export type WebWaitlistSubmitResult =
  | { ok: true; status: 200; resolvedCity: string }
  | {
      ok: false;
      status: 400 | 429 | 503;
      error: "invalid_request" | "rate_limited" | "service_unavailable";
      message: string;
      retryAfterSeconds?: number;
    };

export type SubmitWebWaitlistOptions = {
  clientIp?: string;
  proxySecret?: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  fetchImpl?: typeof fetch;
};

function parseRetryAfterSeconds(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

async function readErrorMessage(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body?.message === "string" && body.message.trim().length > 0) {
      return body.message.trim();
    }
  } catch {
    // Ignore non-JSON error payloads from upstream.
  }
  return undefined;
}

/**
 * Proxies a validated Metro Expansion Waitlist submission from Next.js to the
 * `waitlist-signup` Supabase Edge Function, forwarding trusted visitor IP headers
 * when configured. Never fakes success when Supabase is unconfigured.
 */
export async function submitWebWaitlistSignup(
  input: unknown,
  options: SubmitWebWaitlistOptions = {},
): Promise<WebWaitlistSubmitResult> {
  const parsed = WaitlistSubmissionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: "invalid_request",
      message: parsed.error.issues[0]?.message ?? "Invalid waitlist signup details.",
    };
  }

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
      ok: false,
      status: 503,
      error: "service_unavailable",
      message: "Waitlist signup is unavailable in preview mode.",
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
    const endpoint = `${supabaseUrl}/functions/v1/waitlist-signup`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    };
    if (typeof window === "undefined" && proxySecret && clientIp) {
      headers["x-secondhome-proxy-secret"] = proxySecret;
      headers["x-secondhome-client-ip"] = clientIp;
    }

    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      cache: "no-store",
      body: JSON.stringify({
        metro: parsed.data.metro,
        ...(parsed.data.metro === "Other" && parsed.data.customCity
          ? { customCity: parsed.data.customCity }
          : {}),
        contact: parsed.data.contact,
        source: "web",
      }),
    });

    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get("Retry-After"));
      const upstreamMessage = await readErrorMessage(response);
      return {
        ok: false,
        status: 429,
        error: "rate_limited",
        message: upstreamMessage ?? "Too many waitlist submissions. Please try again later.",
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      };
    }

    if (response.status === 400) {
      const upstreamMessage = await readErrorMessage(response);
      return {
        ok: false,
        status: 400,
        error: "invalid_request",
        message: upstreamMessage ?? "Invalid waitlist signup details.",
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        error: "service_unavailable",
        message: "Unable to save waitlist signup right now.",
      };
    }

    const rawBody: unknown = await response.json();
    const parsedResponse = WaitlistSignupResponseSchema.safeParse(rawBody);
    if (!parsedResponse.success) {
      return {
        ok: false,
        status: 503,
        error: "service_unavailable",
        message: "Received an unexpected waitlist response.",
      };
    }

    return {
      ok: true,
      status: 200,
      resolvedCity: parsedResponse.data.resolvedCity,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "service_unavailable",
      message: "Unable to reach the waitlist service right now.",
    };
  }
}
