import { afterEach, describe, expect, it } from "vitest";
import { GET as getAppleAasa } from "@/app/.well-known/apple-app-site-association/route";
import { GET as getAndroidAssetLinks } from "@/app/.well-known/assetlinks.json/route";
import {
  ANDROID_PACKAGE_NAME,
  buildAndroidAssetLinks,
  buildAppleAppSiteAssociation,
  IOS_BUNDLE_IDENTIFIER,
  parseAndroidSha256Fingerprints,
  parseAppleTeamId,
} from "@/lib/wellKnown";

const SAMPLE_FINGERPRINT =
  "14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5";

describe("wellKnown Universal Links & Android App Links", () => {
  const originalTeamId = process.env.APPLE_TEAM_ID;
  const originalFingerprints = process.env.ANDROID_SHA256_CERT_FINGERPRINTS;

  afterEach(() => {
    process.env.APPLE_TEAM_ID = originalTeamId;
    process.env.ANDROID_SHA256_CERT_FINGERPRINTS = originalFingerprints;
  });

  it("validates Apple Team IDs and builds AASA with exclusions and deep-link paths", () => {
    expect(parseAppleTeamId("ab12cd34ef")).toBe("AB12CD34EF");
    expect(parseAppleTeamId("invalid")).toBeNull();
    expect(parseAppleTeamId(undefined)).toBeNull();

    expect(buildAppleAppSiteAssociation(null)).toEqual({ applinks: { details: [] } });

    const aasa = buildAppleAppSiteAssociation("AB12CD34EF");
    expect(aasa.applinks.details).toHaveLength(1);
    expect(aasa.applinks.details[0]?.appIDs).toEqual([`AB12CD34EF.${IOS_BUNDLE_IDENTIFIER}`]);

    const components = aasa.applinks.details[0]?.components ?? [];
    expect(components.some((c) => c["/"] === "/.well-known/*" && c.exclude === true)).toBe(true);
    expect(components.some((c) => c["/"] === "/api/*" && c.exclude === true)).toBe(true);
    expect(components.some((c) => c["/"] === "/join-household")).toBe(true);
  });

  it("parses, normalizes, deduplicates, and builds Android Digital Asset Links", () => {
    const parsed = parseAndroidSha256Fingerprints(
      ` ${SAMPLE_FINGERPRINT.toLowerCase()} , bad-fingerprint , ${SAMPLE_FINGERPRINT} `,
    );
    expect(parsed).toEqual([SAMPLE_FINGERPRINT]);

    expect(buildAndroidAssetLinks([])).toEqual([]);

    const links = buildAndroidAssetLinks(parsed);
    expect(links).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: ANDROID_PACKAGE_NAME,
          sha256_cert_fingerprints: [SAMPLE_FINGERPRINT],
        },
      },
    ]);
  });

  it("serves AASA and assetlinks.json route handlers with application/json and 200 OK", async () => {
    process.env.APPLE_TEAM_ID = "AB12CD34EF";
    process.env.ANDROID_SHA256_CERT_FINGERPRINTS = SAMPLE_FINGERPRINT;

    const aasaRes = getAppleAasa(
      new Request("https://getsecondhome.com/.well-known/apple-app-site-association"),
    );
    expect(aasaRes.status).toBe(200);
    expect(aasaRes.headers.get("content-type")).toContain("application/json");
    expect(aasaRes.headers.get("x-content-type-options")).toBe("nosniff");
    const aasaJson = (await aasaRes.json()) as ReturnType<typeof buildAppleAppSiteAssociation>;
    expect(aasaJson.applinks.details[0]?.appIDs).toEqual([`AB12CD34EF.${IOS_BUNDLE_IDENTIFIER}`]);

    const assetRes = getAndroidAssetLinks(
      new Request("https://www.getsecondhome.com/.well-known/assetlinks.json"),
    );
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get("content-type")).toContain("application/json");
    expect(assetRes.headers.get("x-content-type-options")).toBe("nosniff");
    const assetJson = (await assetRes.json()) as ReturnType<typeof buildAndroidAssetLinks>;
    expect(assetJson[0]?.target.package_name).toBe(ANDROID_PACKAGE_NAME);
  });
});
