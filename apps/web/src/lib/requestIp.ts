/**
 * Extracts the visitor IP address from Vercel/Next.js proxy headers.
 * Ignores client-supplied `cf-connecting-ip` to prevent spoofing.
 */
export function extractVisitorIp(request: Request): string | undefined {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  return firstHop || undefined;
}
