import { NextResponse } from "next/server";
import { extractVisitorIp } from "@/lib/requestIp";
import { submitWebWaitlistSignup } from "@/lib/waitlist";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "invalid_request",
        message: "Invalid JSON request body.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return NextResponse.json(
      {
        error: "invalid_request",
        message: "Request body must be a JSON object.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const result = await submitWebWaitlistSignup(rawBody, {
    clientIp: extractVisitorIp(request),
  });

  if (!result.ok) {
    const headers: Record<string, string> = { ...NO_STORE_HEADERS };
    if (result.status === 429 && result.retryAfterSeconds !== undefined) {
      headers["Retry-After"] = String(result.retryAfterSeconds);
    }
    return NextResponse.json(
      {
        error: result.error,
        message: result.message,
      },
      { status: result.status, headers },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      resolvedCity: result.resolvedCity,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
