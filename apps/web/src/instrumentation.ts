import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
}

export const onRequestError: typeof Sentry.captureRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { seedRequestCorrelationUrl } = await import("./sentry.server.config");
    if (typeof request?.path === "string") {
      seedRequestCorrelationUrl(request.path);
    }
    const referer = request?.headers?.referer;
    if (typeof referer === "string") {
      seedRequestCorrelationUrl(referer);
    } else if (Array.isArray(referer) && typeof referer[0] === "string") {
      seedRequestCorrelationUrl(referer[0]);
    }
  }
  return Sentry.captureRequestError(error, request, context);
};
