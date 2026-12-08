import { GujaratDistrictSchema } from "@second-home/shared";
import { NextResponse } from "next/server";
import { fetchWebH3Density } from "@/lib/h3Density";

function extractVisitorIp(request: Request): string | undefined {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  return firstHop || undefined;
}

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const rawDistrict = url.searchParams.get("district");

  let district: ReturnType<typeof GujaratDistrictSchema.parse> | undefined;
  if (rawDistrict !== null && rawDistrict.trim() !== "") {
    const parsedDistrict = GujaratDistrictSchema.safeParse(rawDistrict.trim());
    if (!parsedDistrict.success) {
      return NextResponse.json(
        {
          error: "invalid_district",
          message: "Unknown Gujarat district.",
        },
        { status: 400 },
      );
    }
    district = parsedDistrict.data;
  }

  const clientIp = extractVisitorIp(request);
  const result = await fetchWebH3Density({ district, clientIp });

  if (result.rateLimited) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: result.error ?? "Too many map requests. Please wait a moment.",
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
      cells: result.cells,
      count: result.cells.length,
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
