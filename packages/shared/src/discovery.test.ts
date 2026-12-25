import { describe, expect, it } from "vitest";
import {
  buildHouseholdInviteWhatsappUrl,
  buildIcebreakerPresets,
  buildKnownFriendPresets,
  buildWhatsappHandoffUrl,
  evaluateDiscoveryMatches,
  extractSafeOAuthFirstName,
  filterHouseholdsByConnectionView,
  getHouseholdConnectionBadge,
  indexConnectionsByCounterpartUserId,
  PROFESSION_FIELD_LABELS,
  YEARS_IN_METRO_LABELS,
  validateIcebreaker,
  validateKnownFriendNote,
  validateProfileUpdate,
  validateWaitlistSubmission,
} from "./discovery";
import { ALMA_MATER_MAX_LENGTH, BIO_MAX_LENGTH, ICEBREAKER_MAX_LENGTH } from "./enums";
import { getGujaratLocationById } from "./locations";
import { DEFAULT_DISCOVERY_FILTERS } from "./navigation";
import { MAX_MATCH_RESULTS, type PublicHouseholdPin } from "./spatial";

const MED_CENTER = { lat: 29.5124, lng: -98.5742 };
const AHMEDABAD_CITY = getGujaratLocationById("ahmedabad-city")!;

describe("icebreaker anti-abuse validation", () => {
  it("accepts clean greetings and dates/years under 140 chars", () => {
    expect(
      validateIcebreaker("Kem cho! Lived in Ahmedabad 2015-2020, now near Med Center."),
    ).toEqual({
      ok: true,
      text: "Kem cho! Lived in Ahmedabad 2015-2020, now near Med Center.",
    });
    expect(validateIcebreaker("Meet 2026-11-28 - 10 am near Medical Center?").ok).toBe(true);
    expect(validateIcebreaker("Meet 2026-11-28 2026-11-29 - 10 am").ok).toBe(true);
  });

  it("rejects empty, overly long, link-containing, or phone-containing notes", () => {
    expect(validateIcebreaker("   ").ok).toBe(false);
    expect(validateIcebreaker("a".repeat(ICEBREAKER_MAX_LENGTH + 1)).ok).toBe(false);

    expect(validateIcebreaker("Check https://example.com").ok).toBe(false);
    expect(validateIcebreaker("Hit me up at http://evil.test").ok).toBe(false);
    expect(validateIcebreaker("Ping wa.me/12105550199").ok).toBe(false);
    expect(validateIcebreaker("Join t.me/mygroup").ok).toBe(false);

    expect(validateIcebreaker("Call +1 (210) 555-0199").ok).toBe(false);
    expect(validateIcebreaker("Call +1 (210) 555 - 1234").ok).toBe(false);
    expect(validateIcebreaker("Call +1\u00A0(210)\u00A0555\u00A0-\u00A01234").ok).toBe(false);
    expect(validateIcebreaker("Call (210) 555-0199").ok).toBe(false);
    expect(validateIcebreaker("Text me 210 555 0199").ok).toBe(false);
    expect(validateIcebreaker("My number is 2105550199").ok).toBe(false);
    expect(validateIcebreaker("CHECK HTTPS://EXAMPLE.COM").ok).toBe(false);
    expect(validateIcebreaker("PING WA.ME/12105550199").ok).toBe(false);

    const exact140 = `  ${"a".repeat(ICEBREAKER_MAX_LENGTH)}  `;
    expect(validateIcebreaker(exact140)).toEqual({
      ok: true,
      text: "a".repeat(ICEBREAKER_MAX_LENGTH),
    });
  });

  it("clamps emoji-containing presets without splitting surrogate pairs", () => {
    const emojiName = `Raj${"🙏".repeat(60)}`;
    const presets = buildIcebreakerPresets({
      firstName: emojiName,
      hometownName: "Navrangpura, Ahmedabad",
      neighborhoodName: "Medical Center",
      sharedInterests: ["Cricket"],
    });
    for (const preset of presets) {
      expect(preset.length).toBeLessThanOrEqual(ICEBREAKER_MAX_LENGTH);
      expect(validateIcebreaker(preset).ok).toBe(true);
      // Well-formed UTF-16 has no lone surrogates
      expect(/[\uD800-\uDFFF]/.test(preset.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))).toBe(
        false,
      );
    }
  });

  it("builds 3 valid 1-tap presets clamped within 140 characters", () => {
    const presets = buildIcebreakerPresets({
      firstName: "Rohan",
      hometownName: "Navrangpura, Ahmedabad, Gujarat",
      neighborhoodName: "Medical Center",
      sharedInterests: ["Cricket", "Food & Chai"],
    });
    expect(presets).toHaveLength(3);
    for (const preset of presets) {
      expect(preset.length).toBeLessThanOrEqual(ICEBREAKER_MAX_LENGTH);
      expect(validateIcebreaker(preset).ok).toBe(true);
    }

    const longPresets = buildIcebreakerPresets({
      firstName: "A".repeat(60),
      hometownName: "B".repeat(60),
      neighborhoodName: "C".repeat(60),
      sharedInterests: [],
    });
    for (const preset of longPresets) {
      expect(preset.length).toBeLessThanOrEqual(ICEBREAKER_MAX_LENGTH);
      expect(validateIcebreaker(preset).ok).toBe(true);
    }
  });
});

describe("WhatsApp handoff and spouse invite builders", () => {
  it("builds wa.me deep link with E.164 phone and encoded greeting", () => {
    const url = buildWhatsappHandoffUrl({
      phoneE164: "+12105550103",
      recipientFirstName: "Kunal",
      hometownDistrict: "Ahmedabad",
    });
    expect(url.startsWith("https://wa.me/12105550103?text=")).toBe(true);
    expect(decodeURIComponent(url)).toContain("Kem cho Kunal!");
    expect(decodeURIComponent(url)).toContain("Ahmedabad");
    expect(() =>
      buildWhatsappHandoffUrl({
        phoneE164: "2105550103",
        recipientFirstName: "Kunal",
        hometownDistrict: "Ahmedabad",
      }),
    ).toThrow();

    const encoded = buildWhatsappHandoffUrl({
      phoneE164: "+12105550103",
      recipientFirstName: "Raj?foo=bar&baz=1",
      hometownDistrict: "  ",
    });
    expect(encoded.startsWith("https://wa.me/12105550103?text=")).toBe(true);
    expect(encoded.split("?")).toHaveLength(2);
    expect(decodeURIComponent(encoded)).toContain("Raj?foo=bar&baz=1");
    expect(decodeURIComponent(encoded)).toContain("Gujarat neighborhood map");

    const blankName = buildWhatsappHandoffUrl({
      phoneE164: "+12105550103",
      recipientFirstName: "   ",
      hometownDistrict: "Surat",
    });
    expect(decodeURIComponent(blankName)).toContain("Kem cho neighbor!");
  });

  it("builds spouse invite WhatsApp share URL", () => {
    const url = buildHouseholdInviteWhatsappUrl("mockinv0001");
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(url)).toContain(
      "https://getsecondhome.com/join-household?code=mockinv0001",
    );
  });
});

describe("evaluateDiscoveryMatches multi-origin and filter rules", () => {
  const samplePins: PublicHouseholdPin[] = [
    // Mixed Ahmedabad / Vadodara household in 30s
    {
      householdId: "hh-mixed",
      displayLabel: "Patel Family",
      lifeStage: "family_young_kids",
      neighborhoodName: "Medical Center",
      isVerifiedLocal: true,
      publicLat: 29.5215,
      publicLng: -98.5647,
      members: [
        {
          userId: "u-rohan",
          firstName: "Rohan",
          avatarUrl: null,
          ageBracket: "30s",
          hometownName: "Navrangpura, Ahmedabad",
          hometownDistrict: "Ahmedabad",
          hometownLat: 23.0365,
          hometownLng: 72.5611,
          vouchCount: 4,
          interests: ["Cricket"],
        },
        {
          userId: "u-priya",
          firstName: "Priya",
          avatarUrl: null,
          ageBracket: "30s",
          hometownName: "Alkapuri, Vadodara",
          hometownDistrict: "Vadodara",
          hometownLat: 22.3119,
          hometownLng: 73.1723,
          vouchCount: 3,
          interests: ["Parenting"],
        },
      ],
    },
    // Surat household in 40s within 10 mi
    {
      householdId: "hh-surat",
      displayLabel: "Bhatt Family",
      lifeStage: "family_teens",
      neighborhoodName: "Stone Oak",
      isVerifiedLocal: true,
      publicLat: 29.6434,
      publicLng: -98.5001,
      members: [
        {
          userId: "u-viral",
          firstName: "Viral",
          avatarUrl: null,
          ageBracket: "40s",
          hometownName: "Piplod, Surat",
          hometownDistrict: "Surat",
          hometownLat: 21.1591,
          hometownLng: 72.7758,
          vouchCount: 5,
          interests: ["Cricket"],
        },
      ],
    },
  ];

  it("matches multi-origin household on exact_town and preserves ALL linked members", () => {
    const res = evaluateDiscoveryMatches({
      households: samplePins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: { ...DEFAULT_DISCOVERY_FILTERS, originMode: "exact_town", radiusMiles: 10 },
    });
    expect(res).toHaveLength(1);
    expect(res[0]?.householdId).toBe("hh-mixed");
    expect(res[0]?.members).toHaveLength(2);
    expect(res[0]?.members.map((m) => m.firstName)).toEqual(["Rohan", "Priya"]);
  });

  it("filters by originMode=all_gujarat, ageBrackets, lifeStages, radiusMiles, and blockedHouseholdIds", () => {
    const all25 = evaluateDiscoveryMatches({
      households: samplePins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: { ...DEFAULT_DISCOVERY_FILTERS, originMode: "all_gujarat", radiusMiles: 25 },
    });
    expect(all25).toHaveLength(2);

    const teensOnly = evaluateDiscoveryMatches({
      households: samplePins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: {
        originMode: "all_gujarat",
        radiusMiles: 25,
        ageBrackets: ["40s"],
        lifeStages: ["family_teens"],
        connectionView: "all",
      },
    });
    expect(teensOnly.map((h) => h.householdId)).toEqual(["hh-surat"]);

    const blockedExcluded = evaluateDiscoveryMatches({
      households: samplePins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: { ...DEFAULT_DISCOVERY_FILTERS, originMode: "all_gujarat", radiusMiles: 25 },
      blockedHouseholdIds: new Set(["hh-mixed"]),
    });
    expect(blockedExcluded.map((h) => h.householdId)).toEqual(["hh-surat"]);
  });

  it("enforces same-member EXISTS intersection across origin and age bracket", () => {
    const splitAgePin: PublicHouseholdPin = {
      householdId: "hh-split-age",
      displayLabel: "Desai Family",
      lifeStage: "couple",
      neighborhoodName: "Medical Center",
      isVerifiedLocal: true,
      publicLat: 29.52,
      publicLng: -98.57,
      members: [
        {
          userId: "u-ahm-30s",
          firstName: "Aarav",
          avatarUrl: null,
          ageBracket: "30s",
          hometownName: "Navrangpura, Ahmedabad",
          hometownDistrict: "Ahmedabad",
          hometownLat: 23.0365,
          hometownLng: 72.5611,
          vouchCount: 2,
          interests: [],
        },
        {
          userId: "u-vad-20s",
          firstName: "Diya",
          avatarUrl: null,
          ageBracket: "20s",
          hometownName: "Alkapuri, Vadodara",
          hometownDistrict: "Vadodara",
          hometownLat: 22.3119,
          hometownLng: 73.1723,
          vouchCount: 1,
          interests: [],
        },
      ],
    };

    // Ahmedabad is only linked to Aarav (30s), not Diya (20s), so exact_town + 20s must not match
    const noCrossMatch = evaluateDiscoveryMatches({
      households: [splitAgePin],
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: {
        originMode: "exact_town",
        radiusMiles: 10,
        ageBrackets: ["20s"],
        lifeStages: [],
        connectionView: "all",
      },
    });
    expect(noCrossMatch).toHaveLength(0);

    // Matching the Ahmedabad spouse's own age bracket matches AND returns both spouses
    const sameMemberMatch = evaluateDiscoveryMatches({
      households: [splitAgePin],
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: {
        originMode: "exact_town",
        radiusMiles: 10,
        ageBrackets: ["30s"],
        lifeStages: [],
        connectionView: "all",
      },
    });
    expect(sameMemberMatch).toHaveLength(1);
    expect(sameMemberMatch[0]?.members).toHaveLength(2);
  });

  it("enforces radiusMiles filtering, ascending distance order, and LIMIT 100 clamp", () => {
    const within2Miles = evaluateDiscoveryMatches({
      households: samplePins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: { ...DEFAULT_DISCOVERY_FILTERS, originMode: "all_gujarat", radiusMiles: 2 },
    });
    expect(within2Miles.map((h) => h.householdId)).toEqual(["hh-mixed"]);

    const reversedPins = [samplePins[1]!, samplePins[0]!];
    const sorted25Miles = evaluateDiscoveryMatches({
      households: reversedPins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: { ...DEFAULT_DISCOVERY_FILTERS, originMode: "all_gujarat", radiusMiles: 25 },
    });
    expect(sorted25Miles.map((h) => h.householdId)).toEqual(["hh-mixed", "hh-surat"]);
    expect(sorted25Miles[0]!.distanceMeters).toBeLessThan(sorted25Miles[1]!.distanceMeters);

    const manyPins: PublicHouseholdPin[] = Array.from(
      { length: MAX_MATCH_RESULTS + 15 },
      (_, idx) => ({
        ...samplePins[0]!,
        householdId: `hh-bulk-${idx}`,
        members: [
          {
            ...samplePins[0]!.members[0]!,
            userId: `u-bulk-${idx}`,
          },
        ],
      }),
    );
    const clamped = evaluateDiscoveryMatches({
      households: manyPins,
      neighborhoodCenter: MED_CENTER,
      selectedOrigin: AHMEDABAD_CITY,
      filters: { ...DEFAULT_DISCOVERY_FILTERS, originMode: "all_gujarat", radiusMiles: 25 },
    });
    expect(clamped).toHaveLength(MAX_MATCH_RESULTS);
  });
});

describe("metro expansion waitlist validation", () => {
  it("accepts valid email or 10-15 digit phone for preset metros and custom cities", () => {
    expect(
      validateWaitlistSubmission({
        metro: "Austin, TX",
        contact: "  neighbor@example.com  ",
      }),
    ).toEqual({
      ok: true,
      data: {
        metro: "Austin, TX",
        contact: "neighbor@example.com",
        resolvedCity: "Austin, TX",
      },
    });

    const phoneRes = validateWaitlistSubmission({
      metro: "Other",
      customCity: "Sugar Land, TX",
      contact: "+1 (512) 555-0144",
    });
    expect(phoneRes.ok).toBe(true);
    if (phoneRes.ok) {
      expect(phoneRes.data.resolvedCity).toBe("Sugar Land, TX");
    }
  });

  it("rejects missing/invalid customCity, out-of-range contact strings, and malformed inputs", () => {
    expect(
      validateWaitlistSubmission({
        metro: "Other",
        contact: "neighbor@example.com",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Other",
        customCity: " ",
        contact: "neighbor@example.com",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Other",
        customCity: "A",
        contact: "neighbor@example.com",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Other",
        customCity: "C".repeat(81),
        contact: "neighbor@example.com",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Houston, TX",
        contact: "   ",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Houston, TX",
        contact: "not-an-email-or-phone",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Houston, TX",
        contact: "512-555-0199 ext 1",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Dallas-Fort Worth, TX",
        contact: "12345",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Dallas-Fort Worth, TX",
        contact: "1234567890123456",
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Houston, TX",
        contact: `${"a".repeat(110)}@example.com`,
      }).ok,
    ).toBe(false);

    expect(
      validateWaitlistSubmission({
        metro: "Invalid Metro",
        contact: "neighbor@example.com",
      }).ok,
    ).toBe(false);

    expect(validateWaitlistSubmission(null).ok).toBe(false);
  });
});

describe("known_friend notes, presets, indexing, badges, and 3-way map view", () => {
  it("validates optional known_friend notes while blocking URLs, phones, and >140 chars", () => {
    expect(validateKnownFriendNote("")).toEqual({ ok: true, text: null });
    expect(validateKnownFriendNote("   ")).toEqual({ ok: true, text: null });
    expect(validateKnownFriendNote("  Hey from Navratri!  ")).toEqual({
      ok: true,
      text: "Hey from Navratri!",
    });
    expect(validateKnownFriendNote("a".repeat(ICEBREAKER_MAX_LENGTH + 1)).ok).toBe(false);
    expect(validateKnownFriendNote("https://example.com").ok).toBe(false);
    expect(validateKnownFriendNote("wa.me/12105550199").ok).toBe(false);
    expect(validateKnownFriendNote("t.me/mygroup").ok).toBe(false);
    expect(validateKnownFriendNote("Call 210-555-0199").ok).toBe(false);
  });

  it("builds valid known-friend 1-tap presets within 140 chars", () => {
    const presets = buildKnownFriendPresets({
      firstName: "Rohan",
      neighborhoodName: "Medical Center",
    });
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const preset of presets) {
      expect(preset.length).toBeLessThanOrEqual(ICEBREAKER_MAX_LENGTH);
      expect(validateKnownFriendNote(preset).ok).toBe(true);
    }
  });

  it("indexes connections with deterministic precedence (accepted > pending > declined > blocked, newest wins ties)", () => {
    const indexed = indexConnectionsByCounterpartUserId([
      {
        counterpartUserId: "u-1",
        status: "declined",
        direction: "outgoing",
        relationshipType: "neighbor_intro",
        createdAt: "2026-12-24T12:00:00.000Z",
        respondedAt: "2026-12-24T12:30:00.000Z",
      },
      {
        counterpartUserId: "u-1",
        status: "accepted",
        direction: "incoming",
        relationshipType: "known_friend",
        createdAt: "2026-12-20T12:00:00.000Z",
        respondedAt: "2026-12-21T12:00:00.000Z",
      },
      {
        counterpartUserId: "u-2",
        status: "declined",
        direction: "outgoing",
        relationshipType: "neighbor_intro",
        createdAt: "2026-12-22T12:00:00.000Z",
        respondedAt: null,
      },
      {
        counterpartUserId: "u-2",
        status: "pending",
        direction: "outgoing",
        relationshipType: "neighbor_intro",
        createdAt: "2026-12-19T12:00:00.000Z",
        respondedAt: null,
      },
      {
        counterpartUserId: "u-3",
        status: "pending",
        direction: "outgoing",
        relationshipType: "neighbor_intro",
        createdAt: "2026-12-19T12:00:00.000Z",
        respondedAt: null,
      },
      {
        counterpartUserId: "u-3",
        status: "pending",
        direction: "incoming",
        relationshipType: "known_friend",
        createdAt: "2026-12-23T12:00:00.000Z",
        respondedAt: null,
      },
    ]);

    expect(indexed["u-1"]?.status).toBe("accepted");
    expect(indexed["u-1"]?.relationshipType).toBe("known_friend");
    expect(indexed["u-2"]?.status).toBe("pending");
    expect(indexed["u-3"]?.direction).toBe("incoming");
  });

  it("resolves multi-member household connection badge precedence", () => {
    const map = {
      "u-friend": {
        status: "accepted" as const,
        direction: "outgoing" as const,
        relationshipType: "known_friend" as const,
      },
      "u-conn": {
        status: "accepted" as const,
        direction: "incoming" as const,
        relationshipType: "neighbor_intro" as const,
      },
      "u-in": {
        status: "pending" as const,
        direction: "incoming" as const,
        relationshipType: "neighbor_intro" as const,
      },
      "u-out": {
        status: "pending" as const,
        direction: "outgoing" as const,
        relationshipType: "neighbor_intro" as const,
      },
    };

    expect(getHouseholdConnectionBadge(["u-out", "u-in", "u-conn", "u-friend"], map)).toBe(
      "known_friend",
    );
    expect(getHouseholdConnectionBadge(["u-out", "u-in", "u-conn"], map)).toBe("connected");
    expect(getHouseholdConnectionBadge(["u-out", "u-in"], map)).toBe("incoming_pending");
    expect(getHouseholdConnectionBadge(["u-out"], map)).toBe("outgoing_pending");
    expect(getHouseholdConnectionBadge(["u-none"], map)).toBeNull();
  });

  it("filters households for all, my_circle, and new_neighbors map views", () => {
    const discoveryHouseholds = [{ householdId: "hh-1" }, { householdId: "hh-2" }];
    const circleHouseholds = [{ householdId: "hh-1" }, { householdId: "hh-3" }];
    const acceptedHouseholdIds = new Set(["hh-1", "hh-3"]);

    expect(
      filterHouseholdsByConnectionView({
        connectionView: "all",
        discoveryHouseholds,
        circleHouseholds,
        acceptedHouseholdIds,
      }).map((h) => h.householdId),
    ).toEqual(["hh-1", "hh-2"]);

    expect(
      filterHouseholdsByConnectionView({
        connectionView: "my_circle",
        discoveryHouseholds,
        circleHouseholds,
        acceptedHouseholdIds,
      }).map((h) => h.householdId),
    ).toEqual(["hh-1", "hh-3"]);

    expect(
      filterHouseholdsByConnectionView({
        connectionView: "new_neighbors",
        discoveryHouseholds,
        circleHouseholds,
        acceptedHouseholdIds,
      }).map((h) => h.householdId),
    ).toEqual(["hh-2"]);
  });
});

describe("profile enrichment validation", () => {
  it("accepts clean profile and household updates and coerces blanks to null", () => {
    const result = validateProfileUpdate({
      firstName: "  Neil  ",
      avatarUrl: "   ",
      ageBracket: "30s",
      interests: ["Cricket", "Food & Chai", "Cricket"],
      bio: "  From Ahmedabad, moved to SA in 2019-2020. Love chai & trail walks!  ",
      yearsInMetro: "3_to_10_years",
      professionField: "tech_engineering",
      almaMater: "  Nirma University  ",
      updateHousehold: true,
      displayLabel: "  Gandhi Family  ",
      lifeStage: "family_young_kids",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.firstName).toBe("Neil");
      expect(result.data.avatarUrl).toBeNull();
      expect(result.data.interests).toEqual(["Cricket", "Food & Chai"]);
      expect(result.data.almaMater).toBe("Nirma University");
      expect(result.data.displayLabel).toBe("Gandhi Family");
      expect(YEARS_IN_METRO_LABELS[result.data.yearsInMetro!]).toBe("3–10 yrs");
      expect(PROFESSION_FIELD_LABELS[result.data.professionField!]).toBe("Tech / Engineering");
    }
  });

  it("rejects URLs, phone numbers, non-HTTPS avatars, and oversized fields", () => {
    expect(validateProfileUpdate({ firstName: "Neil", bio: "DM wa.me/12105550199" }).ok).toBe(
      false,
    );
    expect(validateProfileUpdate({ firstName: "Neil", bio: "Visit https://example.com" }).ok).toBe(
      false,
    );
    expect(validateProfileUpdate({ firstName: "Neil", bio: "Call +1 (210) 555-0199" }).ok).toBe(
      false,
    );
    expect(validateProfileUpdate({ firstName: "Neil", almaMater: "t.me/spam" }).ok).toBe(false);
    expect(validateProfileUpdate({ firstName: "210-555-0199" }).ok).toBe(false);
    expect(
      validateProfileUpdate({
        firstName: "Neil",
        updateHousehold: true,
        displayLabel: "Patel https://spam.test",
      }).ok,
    ).toBe(false);
    expect(
      validateProfileUpdate({ firstName: "Neil", avatarUrl: "http://cdn.example.com/a.jpg" }).ok,
    ).toBe(false);
    expect(
      validateProfileUpdate({ firstName: "Neil", avatarUrl: "HTTPS://cdn.example.com/a.jpg" }).ok,
    ).toBe(false);
    expect(
      validateProfileUpdate({ firstName: "Neil", bio: "a".repeat(BIO_MAX_LENGTH + 1) }).ok,
    ).toBe(false);
    expect(
      validateProfileUpdate({ firstName: "Neil", almaMater: "a".repeat(ALMA_MATER_MAX_LENGTH + 1) })
        .ok,
    ).toBe(false);
    expect(
      validateProfileUpdate({
        firstName: "Neil",
        interests: ["a", "b", "c", "d", "e", "f"],
      }).ok,
    ).toBe(false);

    const deduped = validateProfileUpdate({
      firstName: "Neil",
      interests: ["Cricket", "Music", "Cooking", "Reading", "Travel", "Cricket"],
    });
    expect(deduped.ok).toBe(true);
    if (deduped.ok) {
      expect(deduped.data.interests).toEqual(["Cricket", "Music", "Cooking", "Reading", "Travel"]);
    }
  });

  it("extracts safe OAuth first names and falls back to Neighbor for links, phones, or blanks", () => {
    expect(extractSafeOAuthFirstName({ first_name: "  Priya  " })).toBe("Priya");
    expect(extractSafeOAuthFirstName({ full_name: "Rohan Patel" })).toBe("Rohan");
    expect(extractSafeOAuthFirstName({ name: "Meera Shah" })).toBe("Meera");
    expect(extractSafeOAuthFirstName({ first_name: "wa.me/12105550199" })).toBe("Neighbor");
    expect(extractSafeOAuthFirstName({ full_name: "210-555-0199 Patel" })).toBe("Neighbor");
    expect(extractSafeOAuthFirstName({ name: "https://spam.test" })).toBe("Neighbor");
    expect(extractSafeOAuthFirstName({ first_name: "A".repeat(80) })).toBe("A".repeat(60));
    expect(extractSafeOAuthFirstName(null)).toBe("Neighbor");
    expect(extractSafeOAuthFirstName({})).toBe("Neighbor");
  });
});
