export function extractUrlCandidate(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (typeof URL !== "undefined" && value instanceof URL) {
    return value.href;
  }
  if (Array.isArray(value) && value.length > 0) {
    return extractUrlCandidate(value[0]);
  }
  if (value && typeof value === "object" && typeof (value as { url?: unknown }).url === "string") {
    return (value as { url: string }).url;
  }
  return undefined;
}

export function extractHintUrls(hint?: {
  input?: unknown;
  request?: unknown;
  response?: unknown;
  xhr?: unknown;
}): string[] {
  const urls: string[] = [];
  const pushUrl = (candidate: unknown) => {
    const extracted = extractUrlCandidate(candidate);
    if (extracted && !urls.includes(extracted)) {
      urls.push(extracted);
    }
  };
  if (hint) {
    pushUrl(hint.input);
    pushUrl(hint.request);
    pushUrl(hint.response);
    const xhrUrl = (hint.xhr as { __sentry_xhr_v3__?: { url?: unknown } } | undefined)
      ?.__sentry_xhr_v3__?.url;
    pushUrl(xhrUrl);
  }
  return urls;
}

export function stripUrlQueryAndHash(raw: string): string {
  const queryIdx = raw.indexOf("?");
  const hashIdx = raw.indexOf("#");
  const cutIdx =
    queryIdx === -1 ? hashIdx : hashIdx === -1 ? queryIdx : Math.min(queryIdx, hashIdx);
  return cutIdx === -1 ? raw : raw.slice(0, cutIdx);
}

export function getPathnameKey(rawUrl: string): string | undefined {
  try {
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://localhost";
    return new URL(rawUrl, origin).pathname;
  } catch {
    return undefined;
  }
}

export function seedOrSanitizeResourceSpan(
  span: object,
  getResourceUrlsForPath: (targetPath: string) => string[] = () => [],
): string[] {
  const data =
    (span as { data?: Record<string, unknown>; attributes?: Record<string, unknown> }).data ??
    (span as { attributes?: Record<string, unknown> }).attributes;
  const op =
    (typeof data?.["sentry.op"] === "string" ? data["sentry.op"] : undefined) ??
    (span as { op?: unknown }).op;
  if (typeof op !== "string" || !op.startsWith("resource.")) {
    return [];
  }
  const candidateUrl =
    (typeof data?.["url.full"] === "string" ? data["url.full"] : undefined) ??
    (typeof data?.["http.url"] === "string" ? data["http.url"] : undefined) ??
    (typeof (span as { description?: unknown }).description === "string"
      ? (span as { description: string }).description
      : undefined) ??
    (typeof (span as { name?: unknown }).name === "string"
      ? (span as { name: string }).name
      : undefined);
  const targetPath = candidateUrl ? getPathnameKey(candidateUrl) : undefined;
  const matchedUrls = targetPath ? getResourceUrlsForPath(targetPath) : [];
  if (matchedUrls.length === 0) {
    const desc = (span as { description?: unknown }).description;
    if (typeof desc === "string") {
      (span as { description: string }).description = stripUrlQueryAndHash(desc);
    }
    const name = (span as { name?: unknown }).name;
    if (typeof name === "string") {
      (span as { name: string }).name = stripUrlQueryAndHash(name);
    }
    if (data) {
      for (const key of ["url.full", "http.url"] as const) {
        if (typeof data[key] === "string") {
          data[key] = stripUrlQueryAndHash(data[key]);
        }
      }
      if ("url.query" in data) {
        delete data["url.query"];
      }
    }
  }
  return matchedUrls;
}
