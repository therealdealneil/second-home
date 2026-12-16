/**
 * Privacy-safe error telemetry helpers.
 * Scrubs phone numbers, GPS coordinates, and Bearer JWTs before logging or forwarding.
 */

const PHONE_PATTERN =
  /(?:\+?[1-9]\d{0,2}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b|\+?[1-9]\d{6,14}/g;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9\-_.]+/gi;
const COORD_PATTERN = /-?\d{1,3}\.\d{4,}/g;
const SENSITIVE_KEY_PATTERN =
  /(?:^|_)(?:lat|lng|latlng|latitude|longitude|coords|exact_current_geog|geog|geom|phone|phone_e164|authorization|token|password|secret|cookie|api_key|jwt|session)(?:$|_)/i;

function isSensitiveKey(key: string): boolean {
  const normalized = key.replace(/-/g, "_").replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return SENSITIVE_KEY_PATTERN.test(normalized);
}

export function scrubSensitiveText(input: string): string {
  return input
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(PHONE_PATTERN, "[PHONE_REDACTED]")
    .replace(COORD_PATTERN, "[COORD_REDACTED]");
}

function sanitizeContextValue(value: unknown, key?: string, depth = 0): unknown {
  if (key && isSensitiveKey(key)) {
    return "[REDACTED]";
  }
  if (typeof value === "string") {
    return scrubSensitiveText(value);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (depth >= 4) {
    return "[TRUNCATED]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeContextValue(item, undefined, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [
      childKey,
      sanitizeContextValue(childValue, childKey, depth + 1),
    ]),
  );
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  const message =
    error instanceof Error ? scrubSensitiveText(error.message) : scrubSensitiveText(String(error));

  const safeContext = context
    ? (sanitizeContextValue(context) as Record<string, unknown>)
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
