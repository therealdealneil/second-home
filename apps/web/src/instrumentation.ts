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
  if (process.env.NEXT_RUNTIME === "nodejs" && typeof request?.path === "string") {
    const { seedRequestCorrelationUrl } = await import("./sentry.server.config");
    seedRequestCorrelationUrl(request.path);
  }
  return Sentry.captureRequestError(error, request, context);
};
