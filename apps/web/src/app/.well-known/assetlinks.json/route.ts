import { NextResponse } from "next/server";
import { buildAndroidAssetLinks, parseAndroidSha256Fingerprints } from "@/lib/wellKnown";

export function GET(request: Request): NextResponse {
  // Read request host so runtime env vars (ANDROID_SHA256_CERT_FINGERPRINTS) are evaluated per request.
  void request.headers.get("host");
  const fingerprints = parseAndroidSha256Fingerprints(process.env.ANDROID_SHA256_CERT_FINGERPRINTS);
  const payload = buildAndroidAssetLinks(fingerprints);

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
