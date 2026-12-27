import {
  scrubSensitiveText,
  scrubSentryEvent,
  scrubTelemetryTextWithUrls,
} from "@second-home/shared";
import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import { Platform } from "react-native";

export { scrubSensitiveText };

const TELEMETRY_TIMEOUT_MS = 5000;
const MAX_STACK_LENGTH = 1500;

function getProductionTelemetryEndpoint(): string | null {
  const raw = process.env.EXPO_PUBLIC_TELEMETRY_ENDPOINT?.trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function sendProductionTelemetry(payload: {
  level: "error" | "warn" | "info";
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
}): void {
  const endpoint = getProductionTelemetryEndpoint();
  if (!endpoint) {
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, TELEMETRY_TIMEOUT_MS);

  try {
    void fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        platform: Platform.OS,
        appVersion: Constants.expoConfig?.version ?? "unknown",
        timestamp: new Date().toISOString(),
      }),
      signal: controller.signal,
    })
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timeoutId);
      });
  } catch {
    clearTimeout(timeoutId);
  }
}

function scrubStackLinesPreservingPositions(
  stackText: string,
  context?: Record<string, unknown>,
  rawErrorMessage?: string,
): string {
  const lineParts = stackText.split("\n").map((line) => {
    const posMatch = /(:[1-9]\d{0,7}(?::[1-9]\d{0,7})?\)?\s*)$/.exec(line);
    if (!posMatch?.[1]) {
      return { prefix: line, suffix: "" };
    }
    return {
      prefix: line.slice(0, line.length - posMatch[1].length),
      suffix: posMatch[1],
    };
  });
  const prefixes = lineParts.map((part) => part.prefix);
  const correlated = scrubSentryEvent({
    ...(rawErrorMessage !== undefined ? { message: rawErrorMessage } : {}),
    extra: {
      ...(context ?? {}),
      __stackPrefixes: prefixes,
    },
  });
  const scrubbedExtra = correlated.extra as Record<string, unknown> | undefined;
  const scrubbedPrefixes = Array.isArray(scrubbedExtra?.__stackPrefixes)
    ? scrubbedExtra.__stackPrefixes
    : null;

  return lineParts
    .map((part, idx) => {
      const candidate = scrubbedPrefixes?.[idx];
      const safePrefix =
        typeof candidate === "string"
          ? candidate
          : scrubSensitiveText(scrubTelemetryTextWithUrls(part.prefix));
      return `${safePrefix}${part.suffix}`;
    })
    .join("\n");
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const correlated = scrubSentryEvent({
    message: rawMessage,
    ...(error instanceof Error
      ? {
          exception: {
            values: [
              {
                type: error.name,
                ...(typeof error.stack === "string" ? { value: error.stack } : {}),
              },
            ],
          },
        }
      : {}),
    ...(context ? { extra: context } : {}),
  });
  const message = correlated.message ?? scrubSensitiveText(rawMessage);
  const stack =
    error instanceof Error && typeof error.stack === "string"
      ? (correlated.exception?.values?.[0]?.value ?? scrubSensitiveText(error.stack)).slice(
          0,
          MAX_STACK_LENGTH,
        )
      : undefined;

  const safeContext = correlated.extra as Record<string, unknown> | undefined;

  if (__DEV__) {
    console.error("[telemetry:error]", message, safeContext ?? "");
    return;
  }

  const scrubbedError = new Error(message);
  scrubbedError.stack = stack ?? `${scrubbedError.name}: ${message}`;
  if (error instanceof Error) {
    const safeName =
      correlated.exception?.values?.[0]?.type ?? scrubTelemetryTextWithUrls(error.name);
    scrubbedError.name = safeName;
    if (typeof error.stack === "string") {
      const newlineIdx = error.stack.indexOf("\n");
      const firstLine = newlineIdx === -1 ? error.stack : error.stack.slice(0, newlineIdx);
      const isHeaderLine = firstLine.startsWith(`${error.name}:`) || firstLine.startsWith("Error:");
      if (isHeaderLine) {
        scrubbedError.stack =
          newlineIdx === -1
            ? `${safeName}: ${message}`
            : `${safeName}: ${message}${scrubStackLinesPreservingPositions(error.stack.slice(newlineIdx), context, rawMessage)}`;
      } else {
        scrubbedError.stack = scrubStackLinesPreservingPositions(error.stack, context, rawMessage);
      }
    } else {
      scrubbedError.stack = `${safeName}: ${message}`;
    }
  }

  Sentry.captureException(scrubbedError, {
    extra: safeContext,
  });

  sendProductionTelemetry({
    level: "error",
    message,
    ...(stack ? { stack } : {}),
    ...(safeContext ? { context: safeContext } : {}),
  });
}

export function captureMessage(message: string, level: "info" | "warn" = "info"): void {
  const safe = scrubTelemetryTextWithUrls(message);
  if (__DEV__) {
    console[level === "warn" ? "warn" : "info"]("[telemetry]", safe);
    return;
  }

  Sentry.captureMessage(safe, level === "warn" ? "warning" : "info");

  sendProductionTelemetry({
    level,
    message: safe,
  });
}
