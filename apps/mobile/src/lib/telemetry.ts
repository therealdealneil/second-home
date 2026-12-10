/**
 * Privacy-safe error telemetry helpers.
 * Scrubs phone numbers, GPS coordinates, and Bearer JWTs before logging or forwarding.
 */

const PHONE_PATTERN = /\+?[1-9]\d{6,14}/g;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9\-_.]+/gi;
const COORD_PATTERN = /-?\d{2,3}\.\d{4,}/g;

export function scrubSensitiveText(input: string): string {
  return input
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(PHONE_PATTERN, "[PHONE_REDACTED]")
    .replace(COORD_PATTERN, "[COORD_REDACTED]");
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  const message =
    error instanceof Error ? scrubSensitiveText(error.message) : scrubSensitiveText(String(error));

  const safeContext = context
    ? Object.fromEntries(
        Object.entries(context).map(([k, v]) => [
          k,
          typeof v === "string" ? scrubSensitiveText(v) : v,
        ]),
      )
    : undefined;

  if (__DEV__) {
    console.error("[telemetry:error]", message, safeContext ?? "");
  }
}

export function captureMessage(message: string, level: "info" | "warn" = "info"): void {
  const safe = scrubSensitiveText(message);
  if (__DEV__) {
    console[level === "warn" ? "warn" : "info"]("[telemetry]", safe);
  }
}
