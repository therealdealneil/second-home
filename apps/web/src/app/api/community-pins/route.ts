import { CommunityPinCategorySchema } from "@second-home/shared";
import { NextResponse } from "next/server";
import { fetchWebCommunityPins } from "@/lib/communityPins";

function extractVisitorIp(request: Request): string | undefined {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  return firstHop || undefined;
}

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const rawCategory = url.searchParams.get("category");

  let category: ReturnType<typeof CommunityPinCategorySchema.parse> | undefined;
  if (rawCategory !== null && rawCategory.trim() !== "") {
    const parsedCategory = CommunityPinCategorySchema.safeParse(rawCategory.trim());
    if (!parsedCategory.success) {
      return NextResponse.json(
        {
          error: "invalid_category",
          message: "Unknown community spot category.",
        },
        { status: 400 },
      );
    }
    category = parsedCategory.data;
  }

  const clientIp = extractVisitorIp(request);
  const result = await fetchWebCommunityPins({ category, clientIp });

  if (result.rateLimited) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: result.error ?? "Too many spot requests. Please wait a moment.",
      },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (result.error) {
    return NextResponse.json(
      {
        error: "service_unavailable",
        message: result.error,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      pins: result.pins,
      count: result.pins.length,
      source: result.source,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
