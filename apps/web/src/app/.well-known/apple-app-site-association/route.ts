import { NextResponse } from "next/server";
import { buildAppleAppSiteAssociation, parseAppleTeamId } from "@/lib/wellKnown";

export function GET(request: Request): NextResponse {
  // Read request host so runtime env vars (APPLE_TEAM_ID) are evaluated per request, not baked at build time.
  void request.headers.get("host");
  const teamId = parseAppleTeamId(process.env.APPLE_TEAM_ID);
  const payload = buildAppleAppSiteAssociation(teamId);

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
