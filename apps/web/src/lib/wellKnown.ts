export const IOS_BUNDLE_IDENTIFIER = "com.getsecondhome.app";
export const ANDROID_PACKAGE_NAME = "com.getsecondhome.app";
export const APP_LINK_HOSTS = ["getsecondhome.com", "www.getsecondhome.com"] as const;

const APPLE_TEAM_ID_REGEX = /^[A-Z0-9]{10}$/;
const ANDROID_SHA256_REGEX = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export type AppleAppSiteAssociation = {
  applinks: {
    details: Array<{
      appIDs: string[];
      components: Array<{
        "/"?: string;
        "?"?: Record<string, string>;
        exclude?: boolean;
        comment?: string;
      }>;
    }>;
  };
};

export type AndroidAssetLinkStatement = {
  relation: ["delegate_permission/common.handle_all_urls"];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
};

/**
 * Validates an Apple Developer Team ID (10 uppercase alphanumeric characters).
 */
export function parseAppleTeamId(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim().toUpperCase();
  return APPLE_TEAM_ID_REGEX.test(trimmed) ? trimmed : null;
}

/**
 * Builds Apple Universal Links (`apple-app-site-association`) payload for
 * `getsecondhome.com` and `www.getsecondhome.com`.
 */
export function buildAppleAppSiteAssociation(teamId: string | null): AppleAppSiteAssociation {
  if (!teamId || !APPLE_TEAM_ID_REGEX.test(teamId)) {
    return {
      applinks: {
        details: [],
      },
    };
  }

  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${IOS_BUNDLE_IDENTIFIER}`],
          components: [
            {
              "/": "/.well-known/*",
              exclude: true,
              comment: "Never intercept well-known verification files",
            },
            {
              "/": "/api/*",
              exclude: true,
              comment: "Never intercept web API endpoints",
            },
            {
              "/": "/",
              "?": { origin_id: "?*" },
              comment: "Flow A Gujarat origin deep-link handoff",
            },
            {
              "/": "/join-household",
              "?": { code: "?*" },
              comment: "Flow B household invite handoff",
            },
            {
              "/": "/household/*",
              comment: "Household detail deep link",
            },
            {
              "/": "/",
              comment: "Root Universal Link",
            },
          ],
        },
      ],
    },
  };
}

/**
 * Parses comma-separated Android SHA-256 certificate fingerprints, normalizing
 * to uppercase colon-delimited hex and deduplicating.
 */
export function parseAndroidSha256Fingerprints(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }

  const seen = new Set<string>();
  const valid: string[] = [];

  for (const part of raw.split(",")) {
    const normalized = part.trim().toUpperCase();
    if (ANDROID_SHA256_REGEX.test(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    }
  }

  return valid;
}

/**
 * Builds Android App Links (`assetlinks.json`) statement list for `com.getsecondhome.app`.
 */
export function buildAndroidAssetLinks(
  fingerprints: readonly string[],
): AndroidAssetLinkStatement[] {
  const validFingerprints = parseAndroidSha256Fingerprints(fingerprints.join(","));
  if (validFingerprints.length === 0) {
    return [];
  }

  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE_NAME,
        sha256_cert_fingerprints: validFingerprints,
      },
    },
  ];
}
