import { DEFAULT_APP_ORIGIN } from "@second-home/shared";
import { describe, expect, it } from "vitest";
import {
  buildMobileAppLaunchUrl,
  buildWebMobileHandoffUrl,
  detectMobilePlatform,
  parseStoreUrl,
  resolveAppOrigin,
} from "@/lib/mobileHandoff";

describe("mobileHandoff helpers", () => {
  it("encodes valid Gujarat origin_id into Universal Link URLs", () => {
    expect(buildWebMobileHandoffUrl("vadodara-alkapuri")).toBe(
      `${DEFAULT_APP_ORIGIN}/?origin_id=vadodara-alkapuri`,
    );
    expect(
      buildWebMobileHandoffUrl("ahmedabad-navrangpura", "https://www.getsecondhome.com/"),
    ).toBe("https://www.getsecondhome.com/?origin_id=ahmedabad-navrangpura");
  });

  it("falls back to base app origin when origin_id is missing or unknown", () => {
    expect(buildWebMobileHandoffUrl(null)).toBe(DEFAULT_APP_ORIGIN);
    expect(buildWebMobileHandoffUrl("unknown-town")).toBe(DEFAULT_APP_ORIGIN);
    expect(resolveAppOrigin("javascript:alert(1)")).toBe(DEFAULT_APP_ORIGIN);
  });

  it("detects iOS, Android, and desktop user agents", () => {
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toBe("ios");
    expect(
      detectMobilePlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36"),
    ).toBe("android");
    expect(detectMobilePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0")).toBe(
      "desktop",
    );
  });

  it("validates HTTPS store URLs and rejects unsafe schemes", () => {
    expect(parseStoreUrl("https://apps.apple.com/app/id123456")).toBe(
      "https://apps.apple.com/app/id123456",
    );
    expect(parseStoreUrl("https://apps.apple.com/app/second-home/id0000000000")).toBeNull();
    expect(parseStoreUrl("http://apps.apple.com/app/id123456")).toBeNull();
    expect(parseStoreUrl("javascript:alert(1)")).toBeNull();
    expect(parseStoreUrl("")).toBeNull();
  });

  it("avoids same-domain Universal Link suppression when building app launch URLs", () => {
    expect(
      buildMobileAppLaunchUrl(
        "https://getsecondhome.com/?origin_id=vadodara-alkapuri",
        "getsecondhome.com",
      ),
    ).toBe("https://www.getsecondhome.com/?origin_id=vadodara-alkapuri");

    expect(
      buildMobileAppLaunchUrl(
        "https://www.getsecondhome.com/join-household?code=mockinv0001",
        "www.getsecondhome.com",
      ),
    ).toBe("https://getsecondhome.com/join-household?code=mockinv0001");

    expect(
      buildMobileAppLaunchUrl(
        "https://preview.example.com/?origin_id=surat-vesu",
        "preview.example.com",
      ),
    ).toBe("secondhome://?origin_id=surat-vesu");

    expect(
      buildMobileAppLaunchUrl("https://getsecondhome.com/?origin_id=surat-vesu", "localhost"),
    ).toBe("https://getsecondhome.com/?origin_id=surat-vesu");
  });
});
