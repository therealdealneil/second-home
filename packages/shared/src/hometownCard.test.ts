import { describe, expect, it } from "vitest";
import { buildHometownCardModel, buildHometownCardWhatsappUrl } from "./hometownCard";
import { getGujaratLocationById } from "./locations";

const SURAT = getGujaratLocationById("surat-city");

describe("buildHometownCardModel", () => {
  it("builds exact-town headline, area badge, and origin deep link for >= 2 households", () => {
    expect(SURAT).toBeDefined();
    const model = buildHometownCardModel({
      origin: SURAT ?? null,
      originMode: "exact_town",
      householdCount: 12,
      neighborhoodLabel: "Stone Oak",
      radiusMiles: 10,
    });

    expect(model.headline).toBe("12 households from Surat are near me in San Antonio");
    expect(model.countLabel).toBe("12");
    expect(model.corridorLabel).toBe("Surat, Gujarat → San Antonio, TX");
    expect(model.areaBadge).toBe("Near Stone Oak · within 10 mi");
    expect(model.originLabel).toBe("Surat");
    expect(model.shareUrl).toBe("https://getsecondhome.com/?origin_id=surat-city");
    expect(model.displayUrl).toBe("getsecondhome.com");
    expect(model.whatsappShareUrl.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(model.whatsappShareUrl.split("?text=")[1] ?? "")).toBe(
      model.whatsappShareText,
    );
    expect(buildHometownCardWhatsappUrl(model)).toBe(model.whatsappShareUrl);
  });

  it("suppresses specific neighborhood for k-anonymity when householdCount < 2", () => {
    const singular = buildHometownCardModel({
      origin: SURAT ?? null,
      originMode: "exact_town",
      householdCount: 1,
      neighborhoodLabel: "Medical Center",
      radiusMiles: 5,
    });

    expect(singular.headline).toBe("1 household from Surat is near me in San Antonio");
    expect(singular.countLabel).toBe("1");
    expect(singular.areaBadge).toBe("Greater San Antonio · within 5 mi");

    const empty = buildHometownCardModel({
      origin: SURAT ?? null,
      originMode: "exact_town",
      householdCount: 0,
      neighborhoodLabel: "Alamo Ranch",
      radiusMiles: 25,
    });

    expect(empty.headline).toBe("Connecting Surat families near me in San Antonio");
    expect(empty.countLabel).toBeNull();
    expect(empty.areaBadge).toBe("Greater San Antonio · within 25 mi");
  });

  it("supports all_gujarat mode and missing origin", () => {
    const allGujarat = buildHometownCardModel({
      origin: SURAT ?? null,
      originMode: "all_gujarat",
      householdCount: 8,
      neighborhoodLabel: "San Antonio",
      radiusMiles: 10,
    });

    expect(allGujarat.headline).toBe("8 Gujarati households are near me in San Antonio");
    expect(allGujarat.originLabel).toBe("All Gujarat");
    expect(allGujarat.corridorLabel).toBe("Gujarat → San Antonio, TX");
    expect(allGujarat.areaBadge).toBe("Greater San Antonio · within 10 mi");
    expect(allGujarat.shareUrl).toBe("https://getsecondhome.com/?origin_id=surat-city");

    const noOriginOne = buildHometownCardModel({
      origin: null,
      originMode: "exact_town",
      householdCount: 1,
      radiusMiles: 10,
    });

    expect(noOriginOne.headline).toBe("1 Gujarati household is near me in San Antonio");
    expect(noOriginOne.shareUrl).toBe("https://getsecondhome.com");

    const noOriginZero = buildHometownCardModel({
      origin: null,
      originMode: "all_gujarat",
      householdCount: 0,
      radiusMiles: 10,
    });

    expect(noOriginZero.headline).toBe("Connecting Gujarati families in San Antonio");
    expect(noOriginZero.countLabel).toBeNull();
  });

  it("rejects invalid counts and malformed base URLs", () => {
    expect(() =>
      buildHometownCardModel({
        origin: null,
        householdCount: -1,
      }),
    ).toThrow();

    expect(() =>
      buildHometownCardModel({
        origin: null,
        householdCount: 2.5,
      }),
    ).toThrow();

    expect(() =>
      buildHometownCardModel({
        origin: null,
        householdCount: 3,
        baseUrl: "https://getsecondhome.com/?foo=bar",
      }),
    ).toThrow();

    expect(() =>
      buildHometownCardModel({
        origin: null,
        householdCount: 3,
        baseUrl: "ftp://getsecondhome.com",
      }),
    ).toThrow();
  });
});
