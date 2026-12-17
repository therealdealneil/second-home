/**
 * Extracts the visitor IP address from Vercel-managed ingress headers.
 *
 * `apps/web` is deployed on Vercel (`docs/00_project_handoff.md`), where Vercel's
 * edge overwrites `x-vercel-forwarded-for`, `x-real-ip`, and `x-forwarded-for`
 * with the verified client IP before invoking Next.js route handlers. Client-supplied
 * `cf-connecting-ip` is ignored.
 */
export function extractVisitorIp(request: Request): string | undefined {
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  return firstHop || undefined;
}
