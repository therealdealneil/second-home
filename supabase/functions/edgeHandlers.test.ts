import { describe, expect, it } from "vitest";
import {
  base64UrlEncode,
  sha256Bytes,
  sha256Hex,
  type AttestationDeps,
} from "./_shared/attestation.ts";
import { parsePostgisPoint } from "./_shared/geo.ts";
import { parseJsonBody } from "./_shared/http.ts";
import { createUpstashRedisClient, type UpstashRedisClient } from "./_shared/redis.ts";
import type { AuthUser, EdgeDbAdapter, HouseholdRow, UserProfileRow } from "./_shared/supabase.ts";
import { canonicalizeAttestationPayload } from "./_shared/validation.ts";
import { createActivateAccountHandler } from "./activate-account/handler.ts";
import { createAuthChallengeHandler } from "./auth-challenge/handler.ts";
import { createBlurredPreviewHandler } from "./blurred-preview/handler.ts";
import { createCreateHouseholdHandler } from "./create-household/handler.ts";
import { createDeleteAccountHandler } from "./delete-account/handler.ts";
import { createGpsHeartbeatHandler } from "./gps-heartbeat/handler.ts";
import { createJoinHouseholdHandler } from "./join-household/handler.ts";
import { createMapQueryHandler } from "./map-query/handler.ts";
import { createNotifyConnectionEventHandler } from "./notify-connection-event/handler.ts";
import { createDispatchMatchAlertsHandler } from "./dispatch-match-alerts/handler.ts";
import {
  dispatchNewHouseholdMatchAlerts,
  sendExpoPushMessages,
  sweepPendingMatchAlerts,
} from "./_shared/notifications.ts";
import { createSendConnectionRequestHandler } from "./send-connection-request/handler.ts";
import { createSendSmsOtpHandler } from "./send-sms-otp/handler.ts";
import { createWaitlistSignupHandler } from "./waitlist-signup/handler.ts";
import { createWebCommunityPinsHandler } from "./web-community-pins/handler.ts";
import { createWebH3DensityHandler } from "./web-h3-density/handler.ts";
import { createCreateCommunityPinHandler } from "./create-community-pin/handler.ts";
import { createUpdateHouseholdLocationHandler } from "./update-household-location/handler.ts";

function createInMemoryRedis(initialNowMs = 1_700_000_000_000): {
  client: UpstashRedisClient;
  store: Map<string, { value: string; expiresAtMs: number }>;
  setNow: (ms: number) => void;
} {
  let nowMs = initialNowMs;
  const store = new Map<string, { value: string; expiresAtMs: number }>();
  const windows = new Map<string, Array<{ ts: number; member: string }>>();
  let memberSeq = 0;

  const purgeExpired = (key: string) => {
    const entry = store.get(key);
    if (entry && entry.expiresAtMs <= nowMs) {
      store.delete(key);
    }
  };

  return {
    store,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    client: {
      async get(key: string) {
        purgeExpired(key);
        return store.get(key)?.value ?? null;
      },
      async setEx(key: string, ttlSeconds: number, value: string) {
        store.set(key, { value, expiresAtMs: nowMs + ttlSeconds * 1000 });
      },
      async setNxEx(key: string, ttlSeconds: number, value: string) {
        purgeExpired(key);
        if (store.has(key)) {
          return false;
        }
        store.set(key, { value, expiresAtMs: nowMs + ttlSeconds * 1000 });
        return true;
      },
      async getDel(key: string) {
        purgeExpired(key);
        const existing = store.get(key);
        if (!existing) {
          return null;
        }
        store.delete(key);
        return existing.value;
      },
      async releaseLockIfOwner(key: string, expectedValue: string) {
        purgeExpired(key);
        const existing = store.get(key);
        if (!existing || existing.value !== expectedValue) {
          return false;
        }
        store.delete(key);
        return true;
      },
      async zRem(key: string, member: string) {
        const hits = windows.get(key);
        if (!hits) {
          return;
        }
        windows.set(
          key,
          hits.filter((h) => h.member !== member),
        );
      },
      async compareAndAdvanceCounter(key: string, newSignCount: number, ttlSeconds: number) {
        purgeExpired(key);
        const existing = store.get(key);
        if (!existing) {
          return false;
        }
        const parsed = JSON.parse(existing.value) as {
          publicKeySpkiBase64: string;
          signCount: number;
        };
        if (newSignCount <= parsed.signCount) {
          return false;
        }
        store.set(key, {
          value: JSON.stringify({ ...parsed, signCount: newSignCount }),
          expiresAtMs: nowMs + ttlSeconds * 1000,
        });
        return true;
      },
      async slidingWindowLimit(key: string, limit: number, windowSeconds: number, ts = nowMs) {
        const windowMs = windowSeconds * 1000;
        const cutoff = ts - windowMs;
        const hits = (windows.get(key) ?? []).filter((h) => h.ts > cutoff);
        if (hits.length >= limit) {
          const oldest = hits[0]?.ts ?? ts;
          windows.set(key, hits);
          return { allowed: false, remaining: 0, resetAtMs: oldest + windowMs };
        }
        const member = `${ts}:${++memberSeq}`;
        hits.push({ ts, member });
        windows.set(key, hits);
        return { allowed: true, remaining: limit - hits.length, resetAtMs: ts + windowMs, member };
      },
      async dualSlidingWindowLimit(
        primaryKey: string,
        secondaryKey: string,
        primaryLimit: number,
        secondaryLimit: number,
        windowSeconds: number,
        ts = nowMs,
      ) {
        const windowMs = windowSeconds * 1000;
        const cutoff = ts - windowMs;
        const hits1 = (windows.get(primaryKey) ?? []).filter((h) => h.ts > cutoff);
        windows.set(primaryKey, hits1);
        if (hits1.length >= primaryLimit) {
          const oldest = hits1[0]?.ts ?? ts;
          return {
            allowed: false,
            blockedBy: 1 as const,
            remaining: 0,
            resetAtMs: oldest + windowMs,
          };
        }

        const hits2 = (windows.get(secondaryKey) ?? []).filter((h) => h.ts > cutoff);
        windows.set(secondaryKey, hits2);
        if (hits2.length >= secondaryLimit) {
          const oldest = hits2[0]?.ts ?? ts;
          return {
            allowed: false,
            blockedBy: 2 as const,
            remaining: 0,
            resetAtMs: oldest + windowMs,
          };
        }

        const member = `${ts}:${++memberSeq}`;
        hits1.push({ ts, member });
        hits2.push({ ts, member });
        windows.set(primaryKey, hits1);
        windows.set(secondaryKey, hits2);
        return {
          allowed: true,
          remaining: Math.min(primaryLimit - hits1.length, secondaryLimit - hits2.length),
          resetAtMs: ts + windowMs,
        };
      },
    },
  };
}

function encodeEwkbPoint(lng: number, lat: number): string {
  const buf = new ArrayBuffer(25);
  const view = new DataView(buf);
  view.setUint8(0, 1); // little-endian
  view.setUint32(1, 0x2000_0001, true); // Point + SRID flag
  view.setUint32(5, 4326, true);
  view.setFloat64(9, lng, true);
  view.setFloat64(17, lat, true);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function rawP256ToDer(raw: Uint8Array): Uint8Array {
  const encodeInt = (slice: Uint8Array): Uint8Array => {
    let start = 0;
    while (start < slice.length - 1 && slice[start] === 0) {
      start++;
    }
    const trimmed = slice.slice(start);
    const needsPad = (trimmed[0] ?? 0) >= 0x80;
    const out = new Uint8Array(2 + trimmed.length + (needsPad ? 1 : 0));
    out[0] = 0x02;
    out[1] = trimmed.length + (needsPad ? 1 : 0);
    if (needsPad) {
      out[2] = 0x00;
      out.set(trimmed, 3);
    } else {
      out.set(trimmed, 2);
    }
    return out;
  };
  const rDer = encodeInt(raw.slice(0, 32));
  const sDer = encodeInt(raw.slice(32, 64));
  const seq = new Uint8Array(2 + rDer.length + sDer.length);
  seq[0] = 0x30;
  seq[1] = rDer.length + sDer.length;
  seq.set(rDer, 2);
  seq.set(sDer, 2 + rDer.length);
  return seq;
}

function encodeAppleAssertionCbor(authenticatorData: Uint8Array, signature: Uint8Array): string {
  const enc = new TextEncoder();
  const cborBytes = (b: Uint8Array) => {
    const header =
      b.length < 24 ? new Uint8Array([0x40 | b.length]) : new Uint8Array([0x58, b.length]);
    const out = new Uint8Array(header.length + b.length);
    out.set(header, 0);
    out.set(b, header.length);
    return out;
  };
  const cborText = (t: string) => {
    const b = enc.encode(t);
    const out = new Uint8Array(1 + b.length);
    out[0] = 0x60 | b.length;
    out.set(b, 1);
    return out;
  };
  const parts = [
    new Uint8Array([0xa2]),
    cborText("authenticatorData"),
    cborBytes(authenticatorData),
    cborText("signature"),
    cborBytes(signature),
  ];
  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  const full = new Uint8Array(totalLen);
  let offset = 0;
  for (const p of parts) {
    full.set(p, offset);
    offset += p.length;
  }
  let binary = "";
  for (const b of full) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

async function createAppleAttestationFixture(params: {
  appleAppId: string;
  userId: string;
  keyId: string;
  nonce: string;
  payload: unknown;
  signCount: number;
  redis: UpstashRedisClient;
}) {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey));
  let spkiBin = "";
  for (const b of spki) spkiBin += String.fromCharCode(b);
  await params.redis.setEx(
    `app_attest_key:${params.userId}:${params.keyId}`,
    3600,
    JSON.stringify({ publicKeySpkiBase64: btoa(spkiBin), signCount: params.signCount - 1 }),
  );

  const payloadHash = await sha256Hex(canonicalizeAttestationPayload(params.payload));
  const rpIdHash = await sha256Bytes(params.appleAppId);
  const authData = new Uint8Array(37);
  authData.set(rpIdHash, 0);
  authData[32] = 0x01;
  new DataView(authData.buffer).setUint32(33, params.signCount, false);

  const clientDataHash = await sha256Bytes(`${params.nonce}:${payloadHash}`);
  const signedData = new Uint8Array(authData.length + clientDataHash.length);
  signedData.set(authData, 0);
  signedData.set(clientDataHash, authData.length);

  const rawSig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, signedData),
  );
  const derSig = rawP256ToDer(rawSig);
  const token = encodeAppleAssertionCbor(authData, derSig);

  return {
    platform: "ios" as const,
    nonce: params.nonce,
    token,
    keyId: params.keyId,
    payloadHash,
  };
}

function createInMemoryDb(authUsers: Record<string, AuthUser>): {
  db: EdgeDbAdapter;
  households: Map<string, HouseholdRow>;
  users: Map<string, UserProfileRow & { household_id: string }>;
  connections: Array<{
    id: string;
    requester_id: string;
    recipient_id: string;
    status: string;
    created_at: string;
  }>;
  failNextProfileInsert: { value: boolean };
} {
  const households = new Map<string, HouseholdRow>();
  const users = new Map<string, UserProfileRow & { household_id: string }>();
  const connections: Array<{
    id: string;
    requester_id: string;
    recipient_id: string;
    status: string;
    icebreaker_text?: string | null;
    relationship_type?: "neighbor_intro" | "known_friend";
    created_at: string;
  }> = [];
  const failNextProfileInsert = { value: false };
  let hhSeq = 1;
  let connSeq = 1;

  const locations = new Map([
    [
      "vadodara-alkapuri",
      {
        id: "vadodara-alkapuri",
        display_name: "Alkapuri, Vadodara, Gujarat",
        district: "Vadodara",
        lat: 22.3119,
        lng: 73.1723,
      },
    ],
    [
      "surat-vesu",
      {
        id: "surat-vesu",
        display_name: "Vesu, Surat, Gujarat",
        district: "Surat",
        lat: 21.1418,
        lng: 72.7709,
      },
    ],
  ]);

  const db: EdgeDbAdapter = {
    async getAuthUser(jwt: string) {
      return authUsers[jwt] ?? null;
    },
    async getUserProfile(userId: string) {
      return users.get(userId) ?? null;
    },
    async getGujaratLocation(locationId: string) {
      return locations.get(locationId) ?? null;
    },
    async createHouseholdWithAdmin(input) {
      if (failNextProfileInsert.value) {
        failNextProfileInsert.value = false;
        throw new Error("Simulated atomic creation failure");
      }
      if (users.has(input.userId)) {
        const err = new Error("duplicate") as Error & { code?: string };
        err.code = "23505";
        throw err;
      }
      const id = `00000000-0000-4000-8000-${String(hhSeq++).padStart(12, "0")}`;
      const row: HouseholdRow = {
        id,
        display_label: input.displayLabel,
        life_stage: input.lifeStage,
        exact_current_geog: encodeEwkbPoint(input.exactPoint.lng, input.exactPoint.lat),
        public_current_geog: encodeEwkbPoint(input.publicPoint.lng, input.publicPoint.lat),
        h3_index_res7: input.h3IndexRes7,
        neighborhood_name: input.neighborhoodName,
        invite_code: `invite_${hhSeq}`,
        is_verified_local: false,
      };
      households.set(id, row);
      users.set(input.userId, {
        id: input.userId,
        household_id: id,
        status: input.status,
        last_verified_at: input.lastVerifiedAt,
      });
      return {
        id: row.id,
        display_label: row.display_label,
        life_stage: row.life_stage,
        h3_index_res7: row.h3_index_res7,
        neighborhood_name: row.neighborhood_name,
        invite_code: row.invite_code,
        is_verified_local: row.is_verified_local,
      };
    },
    async updateHouseholdLocationAtomic(input) {
      const user = users.get(input.userId);
      if (!user) {
        throw new Error("USER_NOT_FOUND");
      }
      const household = households.get(user.household_id);
      if (!household) {
        throw new Error("HOUSEHOLD_NOT_FOUND");
      }
      if (input.accountStatus === "quarantined" && user.status === "active") {
        user.status = "quarantined";
      }
      user.last_verified_at = input.nowIso;
      user.last_gps_lat = input.exactPoint.lat;
      user.last_gps_lng = input.exactPoint.lng;
      user.last_gps_at = input.nowIso;
      household.exact_current_geog = encodeEwkbPoint(input.exactPoint.lng, input.exactPoint.lat);
      household.public_current_geog = encodeEwkbPoint(input.publicPoint.lng, input.publicPoint.lat);
      household.h3_index_res7 = input.h3IndexRes7;
      household.neighborhood_name = input.neighborhoodName;
      return {
        household_id: household.id,
        neighborhood_name: input.neighborhoodName,
        h3_index_res7: input.h3IndexRes7,
        public_lat: input.publicPoint.lat,
        public_lng: input.publicPoint.lng,
        is_verified_local: household.is_verified_local,
        location_updated_at: input.nowIso,
      };
    },
    async createUserProfile(input) {
      if (failNextProfileInsert.value) {
        failNextProfileInsert.value = false;
        throw new Error("Simulated profile failure");
      }
      users.set(input.id, {
        id: input.id,
        household_id: input.householdId,
        status: input.status,
        last_verified_at: input.lastVerifiedAt,
      });
    },
    async getHouseholdByInviteCode(inviteCode: string) {
      for (const hh of households.values()) {
        if (hh.invite_code === inviteCode) {
          return hh;
        }
      }
      return null;
    },
    async getHouseholdExactPoint(householdId: string) {
      const hh = households.get(householdId);
      return hh ? parsePostgisPoint(hh.exact_current_geog) : null;
    },
    async isHouseholdVerifiedLocal(householdId: string) {
      return households.get(householdId)?.is_verified_local ?? false;
    },
    async hasBlockedConnectionWithHousehold(userId: string, targetHouseholdId: string) {
      const targetMemberIds = new Set(
        Array.from(users.values())
          .filter((u) => u.household_id === targetHouseholdId)
          .map((u) => u.id),
      );
      return connections.some(
        (c) =>
          c.status === "blocked" &&
          ((c.requester_id === userId && targetMemberIds.has(c.recipient_id)) ||
            (c.recipient_id === userId && targetMemberIds.has(c.requester_id))),
      );
    },
    async hasExistingActiveOrPendingConnection(userA: string, userB: string) {
      return connections.some(
        (c) =>
          (c.status === "pending" || c.status === "accepted") &&
          ((c.requester_id === userA && c.recipient_id === userB) ||
            (c.requester_id === userB && c.recipient_id === userA)),
      );
    },
    async createConnectionRequest(input) {
      const id = `00000000-0000-4000-9000-${String(connSeq++).padStart(12, "0")}`;
      const createdAt = "2026-11-28T10:00:00.000Z";
      connections.push({
        id,
        requester_id: input.requesterId,
        recipient_id: input.recipientId,
        status: "pending",
        icebreaker_text: input.icebreakerText,
        relationship_type: input.relationshipType,
        created_at: createdAt,
      });
      return { id, createdAt };
    },
    async findMatchingHouseholds() {
      return [];
    },
    async getWebH3Density() {
      return [];
    },
    async getWebH3CellTotals() {
      return [];
    },
    async triggerPhoneChangeOtp() {
      return { ok: true };
    },
    async getUserHometownPoint() {
      return { lat: 22.3072, lng: 73.1812 };
    },
    async getUserTrustFlags(userId) {
      const user = users.get(userId);
      const hh = user ? households.get(user.household_id) : undefined;
      return {
        isVerifiedLocal: Boolean(hh?.is_verified_local),
        isHometownVisitVerified: false,
      };
    },
    async quarantineUser(userId) {
      const user = users.get(userId);
      if (user && (user.status === "active" || user.status === "paused")) {
        user.status = "quarantined";
      }
    },
    async setUserPinLock(userId, lockedUntilIso) {
      const user = users.get(userId);
      if (user) {
        user.pin_locked_until = lockedUntilIso;
      }
    },
    async setUserLastGps(userId, fix, recordedAtIso) {
      const user = users.get(userId);
      if (user) {
        user.last_gps_lat = fix.lat;
        user.last_gps_lng = fix.lng;
        user.last_gps_at = recordedAtIso;
      }
    },
    async recordGpsHeartbeat() {
      return { isVerifiedLocal: false, isHometownVisitVerified: false };
    },
    async getBlurredMatchPreview(params) {
      return {
        exactMatchCount: 1,
        nearby2MiCount: 1,
        totalCount: 4,
        usedAllGujaratFallback: true,
        effectiveRadiusMeters: Math.max(params.currentRadiusMeters, 24_140.16),
        blurredPins: [{ public_lat: 29.512, public_lng: -98.574, member_count: 2 }],
      };
    },
    async createWaitlistSignup() {
      return { id: "wl-1", alreadySignedUp: false };
    },
    async createCommunityPin(input) {
      return {
        id: "20000000-0000-4000-8000-000000000099",
        name: input.name,
        category: input.category,
        neighborhood_name: input.neighborhoodName,
        address_line: input.addressLine,
        notes: input.notes,
        lat: input.lat,
        lng: input.lng,
        endorsement_count: 1,
        created_at: "2026-12-16T00:00:00.000Z",
      };
    },
    async getWebCommunityPins(options) {
      const sample = [
        {
          id: "20000000-0000-4000-8000-000000000001",
          name: "Wurzbach Indian Grocery",
          category: "grocery",
          neighborhood_name: "Medical Center",
          address_line: "8420 Wurzbach Rd",
          notes: "Fresh methi and weekend khaman-dhokla trays.",
          lat: 29.5142,
          lng: -98.5731,
          endorsement_count: 12,
          created_at: "2026-12-15T10:00:00.000Z",
        },
        {
          id: "20000000-0000-4000-8000-000000000002",
          name: "BAPS Mandir San Antonio",
          category: "temple",
          neighborhood_name: "Northeast Corridor",
          address_line: "12800 Nacogdoches Rd",
          notes: "Weekly sabha and festive Annakut gatherings.",
          lat: 29.5582,
          lng: -98.4048,
          endorsement_count: 18,
          created_at: "2026-12-15T10:00:00.000Z",
        },
      ];
      return options?.category ? sample.filter((pin) => pin.category === options.category) : sample;
    },
  };

  return { db, households, users, connections, failNextProfileInsert };
}

describe("parsePostgisPoint", () => {
  it("parses EWKB hex, WKT, and GeoJSON points", () => {
    const ewkb = encodeEwkbPoint(-98.5742, 29.5124);
    const parsedEwkb = parsePostgisPoint(ewkb);
    expect(parsedEwkb?.lat).toBeCloseTo(29.5124, 6);
    expect(parsedEwkb?.lng).toBeCloseTo(-98.5742, 6);

    expect(parsePostgisPoint("SRID=4326;POINT(-98.5742 29.5124)")).toEqual({
      lat: 29.5124,
      lng: -98.5742,
    });
    expect(parsePostgisPoint({ type: "Point", coordinates: [-98.5742, 29.5124] })).toEqual({
      lat: 29.5124,
      lng: -98.5742,
    });
  });
});

describe("Edge Function handlers", () => {
  const USER_A = "11111111-1111-4111-8111-111111111111";
  const USER_B = "22222222-2222-4222-8222-222222222222";
  const USER_NO_PHONE = "33333333-3333-4333-8333-333333333333";
  const APPLE_APP_ID = "TEAM123.app.secondhome.mobile";

  const authUsers: Record<string, AuthUser> = {
    "jwt-a": { id: USER_A, phone: "+12105550101" },
    "jwt-b": { id: USER_B, phone: "+12105550202" },
    "jwt-no-phone": { id: USER_NO_PHONE, phone: null },
  };

  it("issues single-use 60s challenge nonces via auth-challenge", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb(authUsers);
    const handler = createAuthChallengeHandler({
      db,
      redis: redis.client,
      nowMs: () => 1_700_000_000_000,
    });

    const unauth = await handler(new Request("https://edge.local/auth-challenge"));
    expect(unauth.status).toBe(401);

    const res = await handler(
      new Request("https://edge.local/auth-challenge", {
        method: "GET",
        headers: { Authorization: "Bearer jwt-a" },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("30");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("29");
    expect(res.headers.get("X-RateLimit-Reset")).toBeTruthy();
    const body = (await res.json()) as {
      nonce: string;
      expiresInSeconds: number;
      expiresAt: string;
    };
    expect(body.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(body.expiresInSeconds).toBe(60);
    expect(body.expiresAt).toBe(new Date(1_700_000_000_000 + 60_000).toISOString());
    expect(await redis.client.get(`auth_nonce:${USER_A}:${body.nonce}`)).toBe("1");

    // Verify expiresAt uses issuance-time clock rather than rate-limit check clock
    let tick = 0;
    const driftingNowMs = () => {
      tick += 1;
      return tick === 1 ? 1_700_000_000_000 : 1_700_000_005_000;
    };
    const driftingHandler = createAuthChallengeHandler({
      db,
      redis: redis.client,
      nowMs: driftingNowMs,
    });
    const driftRes = await driftingHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "GET",
        headers: { Authorization: "Bearer jwt-a" },
      }),
    );
    expect(driftRes.status).toBe(200);
    const driftBody = (await driftRes.json()) as { expiresAt: string };
    expect(driftBody.expiresAt).toBe(new Date(1_700_000_005_000 + 60_000).toISOString());
  });

  it("rate limits auth-challenge nonce issuance (30/min), key enrollment (5/hr), and fails closed (503) on Redis error", async () => {
    const nowMs = 1_700_000_000_000;
    const redis = createInMemoryRedis(nowMs);
    const { db } = createInMemoryDb(authUsers);
    const handler = createAuthChallengeHandler({
      db,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "enforce", appleAppId: APPLE_APP_ID },
      nowMs: () => nowMs,
    });

    for (let i = 0; i < 30; i++) {
      const r = await handler(
        new Request("https://edge.local/auth-challenge", {
          method: "GET",
          headers: { Authorization: "Bearer jwt-a" },
        }),
      );
      expect(r.status).toBe(200);
    }

    const limitedNonce = await handler(
      new Request("https://edge.local/auth-challenge", {
        method: "GET",
        headers: { Authorization: "Bearer jwt-a" },
      }),
    );
    expect(limitedNonce.status).toBe(429);
    expect(limitedNonce.headers.get("Retry-After")).toBeTruthy();
    expect(((await limitedNonce.json()) as { error: string }).error).toBe("rate_limit_exceeded");

    // Separate user for key enrollment rate limit (5 attempts / hr)
    for (let i = 0; i < 5; i++) {
      const r = await handler(
        new Request("https://edge.local/auth-challenge", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-b", "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register_apple_key",
            keyId: btoa(`key-${i}`),
            attestationObject: btoa("not-cbor"),
            nonce: `nonce_reg_${String(i).padStart(12, "0")}`,
          }),
        }),
      );
      expect(r.status).toBe(403);
      expect(r.headers.get("X-RateLimit-Limit")).toBe("5");
    }

    const limitedReg = await handler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-b", "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register_apple_key",
          keyId: btoa("key-5"),
          attestationObject: btoa("not-cbor"),
          nonce: "nonce_reg_000000000005",
        }),
      }),
    );
    expect(limitedReg.status).toBe(429);
    expect(limitedReg.headers.get("Retry-After")).toBeTruthy();
    expect(((await limitedReg.json()) as { error: string }).error).toBe("rate_limit_exceeded");

    // Redis outage -> 503 rate_limit_unavailable
    const failingRedis: UpstashRedisClient = {
      ...redis.client,
      async slidingWindowLimit() {
        throw new Error("redis down");
      },
    };
    const failingHandler = createAuthChallengeHandler({ db, redis: failingRedis });
    const outageRes = await failingHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "GET",
        headers: { Authorization: "Bearer jwt-a" },
      }),
    );
    expect(outageRes.status).toBe(503);
    expect(((await outageRes.json()) as { error: string }).error).toBe("rate_limit_unavailable");

    // Redis outage on register_apple_key rate limit -> 503 rate_limit_unavailable
    const regOutageRedis: UpstashRedisClient = {
      ...redis.client,
      async slidingWindowLimit(key, limit, windowSeconds, ts) {
        if (key.startsWith("rl:auth_challenge_register:")) {
          throw new Error("redis down on register");
        }
        return redis.client.slidingWindowLimit(key, limit, windowSeconds, ts);
      },
    };
    const regOutageHandler = createAuthChallengeHandler({
      db,
      redis: regOutageRedis,
      attestation: { redis: regOutageRedis, mode: "enforce", appleAppId: APPLE_APP_ID },
      nowMs: () => nowMs + 120_000,
    });
    const regOutageRes = await regOutageHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register_apple_key",
          keyId: btoa("key-outage"),
          attestationObject: btoa("not-cbor"),
          nonce: "nonce_reg_outage_0001",
        }),
      }),
    );
    expect(regOutageRes.status).toBe(503);
    expect(((await regOutageRes.json()) as { error: string }).error).toBe("rate_limit_unavailable");
  });

  it("creates household with Apple App Attest, enforces single-use nonce, and never leaks exact_current_geog or phone_e164", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb(authUsers);
    const attestationDeps: AttestationDeps = {
      redis: redis.client,
      mode: "enforce",
      appleAppId: APPLE_APP_ID,
    };

    const challengeHandler = createAuthChallengeHandler({ db, redis: redis.client });
    const challengeRes = await challengeHandler(
      new Request("https://edge.local/auth-challenge", {
        headers: { Authorization: "Bearer jwt-a" },
      }),
    );
    const { nonce } = (await challengeRes.json()) as { nonce: string };

    const payloadWithoutAttestation = {
      gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 12, mocked: false },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
      lifeStage: "family_young_kids",
    };

    const attestation = await createAppleAttestationFixture({
      appleAppId: APPLE_APP_ID,
      userId: USER_A,
      keyId: btoa("device-key-1"),
      nonce,
      payload: payloadWithoutAttestation,
      signCount: 1,
      redis: redis.client,
    });

    const createHandler = createCreateHouseholdHandler({
      db,
      redis: redis.client,
      attestation: attestationDeps,
      latLngToH3Res7: () => "874880102ffffff",
      rng: () => 0.37,
    });

    const res = await createHandler(
      new Request("https://edge.local/create-household", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-a",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ attestation, ...payloadWithoutAttestation }),
      }),
    );

    expect(res.status).toBe(201);
    const rawText = await res.text();
    expect(rawText).not.toContain("exact_current_geog");
    expect(rawText).not.toContain("phone_e164");
    expect(rawText).not.toContain("29.5124");
    expect(rawText).not.toContain("-98.5742");
    expect(rawText).not.toContain("+12105550101");

    const json = JSON.parse(rawText) as { status: string; h3IndexRes7: string; inviteCode: string };
    expect(json.status).toBe("active");
    expect(json.h3IndexRes7).toBe("874880102ffffff");
    expect(json.inviteCode).toBeTruthy();

    // Replaying the same nonce must fail with 403
    const replay = await createHandler(
      new Request("https://edge.local/create-household", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-a",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ attestation, ...payloadWithoutAttestation }),
      }),
    );
    expect(replay.status).toBe(403);
  });

  it("rejects mock GPS, outside San Antonio (422 waitlist), missing phone (403), and quarantines low-precision coords", async () => {
    const redis = createInMemoryRedis();
    const { db, households, failNextProfileInsert } = createInMemoryDb(authUsers);
    const attestationDeps: AttestationDeps = {
      redis: redis.client,
      mode: "dev_bypass",
    };

    const createHandler = createCreateHouseholdHandler({
      db,
      redis: redis.client,
      attestation: attestationDeps,
      latLngToH3Res7: () => "874880102ffffff",
    });

    const sendWithNonce = async (jwt: string, userId: string, body: Record<string, unknown>) => {
      const nonce = `nonce_${Math.random().toString(16).slice(2)}`.padEnd(20, "0");
      await redis.client.setEx(`auth_nonce:${userId}:${nonce}`, 60, "1");
      const payloadHash = await sha256Hex(canonicalizeAttestationPayload(body));
      return createHandler(
        new Request("https://edge.local/create-household", {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: {
              platform: "android",
              nonce,
              token: "play-token",
              payloadHash,
            },
            ...body,
          }),
        }),
      );
    };

    // Missing verified phone
    const noPhoneRes = await sendWithNonce("jwt-no-phone", USER_NO_PHONE, {
      gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Dev",
    });
    expect(noPhoneRes.status).toBe(403);

    // Mock GPS
    const mockRes = await sendWithNonce("jwt-a", USER_A, {
      gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10, mocked: true },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
    });
    expect(mockRes.status).toBe(403);

    // Outside San Antonio -> 422 waitlistEligible
    const outsideRes = await sendWithNonce("jwt-a", USER_A, {
      gps: { lat: 30.2672, lng: -97.7431, accuracyMeters: 10 },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
    });
    expect(outsideRes.status).toBe(422);
    expect(await outsideRes.json()).toMatchObject({
      error: "outside_san_antonio",
      waitlistEligible: true,
    });

    // Rollback on profile insert failure
    failNextProfileInsert.value = true;
    const rollbackRes = await sendWithNonce("jwt-a", USER_A, {
      gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
    });
    expect(rollbackRes.status).toBe(500);
    expect(households.size).toBe(0);

    // Low precision coordinates -> silent quarantine
    const quarantineRes = await sendWithNonce("jwt-a", USER_A, {
      gps: { lat: 29.51, lng: -98.57, accuracyMeters: 10 },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
    });
    expect(quarantineRes.status).toBe(201);
    expect(await quarantineRes.json()).toMatchObject({ status: "quarantined" });
  });

  it("enforces impossible travel (> 600 mph) lock and 25-mile proximity on join-household", async () => {
    const redis = createInMemoryRedis(1_700_000_000_000);
    const { db, households } = createInMemoryDb(authUsers);
    const attestationDeps: AttestationDeps = {
      redis: redis.client,
      mode: "dev_bypass",
    };

    // Seed household via createHouseholdWithAdmin for proximity tests
    const ADMIN_SEED = "99999999-9999-4999-8999-999999999999";
    const hh = await db.createHouseholdWithAdmin({
      displayLabel: "Patel Household",
      lifeStage: "couple",
      exactPoint: { lat: 29.703, lng: -98.1245 }, // New Braunfels (NE edge of polygon)
      publicPoint: { lat: 29.71, lng: -98.13 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "New Braunfels",
      userId: ADMIN_SEED,
      firstName: "Seed",
      avatarUrl: null,
      phoneE164: "+12105559999",
      ageBracket: "30s",
      hometownName: "Alkapuri, Vadodara, Gujarat",
      hometownDistrict: "Vadodara",
      hometownPoint: { lat: 22.3119, lng: 73.1723 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-11-28T10:00:00.000Z",
    });

    const joinHandler = createJoinHouseholdHandler({
      db,
      redis: redis.client,
      attestation: attestationDeps,
      nowMs: () => 1_700_000_060_000,
    });

    const sendJoin = async (body: Record<string, unknown>) => {
      const nonce = `nonce_${Math.random().toString(16).slice(2)}`.padEnd(20, "0");
      await redis.client.setEx(`auth_nonce:${USER_B}:${nonce}`, 60, "1");
      const payloadHash = await sha256Hex(canonicalizeAttestationPayload(body));
      return joinHandler(
        new Request("https://edge.local/join-household", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-b", "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: { platform: "android", nonce, token: "tok", payloadHash },
            ...body,
          }),
        }),
      );
    };

    // Alamo Ranch is inside San Antonio polygon, but > 35 miles from New Braunfels -> 403
    const farJoin = await sendJoin({
      gps: { lat: 29.4928, lng: -98.7115, accuracyMeters: 15 },
      inviteCode: hh.invite_code,
      hometownLocationId: "surat-vesu",
      firstName: "Diya",
    });
    expect(farJoin.status).toBe(403);
    expect(await farJoin.json()).toMatchObject({ error: "outside_household_proximity" });

    // Impossible travel: seed last_gps in Ahmedabad 60 seconds ago -> locks pin updates for 24h
    await redis.client.setEx(
      `last_gps:${USER_B}`,
      3600,
      JSON.stringify({ lat: 23.0225, lng: 72.5714, timestampMs: 1_700_000_000_000 }),
    );
    const teleportRes = await sendJoin({
      gps: { lat: 29.7031, lng: -98.1246, accuracyMeters: 15 },
      inviteCode: hh.invite_code,
      hometownLocationId: "surat-vesu",
      firstName: "Diya",
    });
    expect(teleportRes.status).toBe(403);
    expect(await teleportRes.json()).toMatchObject({ error: "impossible_travel" });
    expect(await redis.client.get(`pin_lock:${USER_B}`)).toBe("1");

    // Clear lock & last_gps -> valid join succeeds and omits inviteCode
    redis.store.delete(`pin_lock:${USER_B}`);
    redis.store.delete(`last_gps:${USER_B}`);
    const okJoin = await sendJoin({
      gps: { lat: 29.7031, lng: -98.1246, accuracyMeters: 15 },
      inviteCode: hh.invite_code,
      hometownLocationId: "surat-vesu",
      firstName: "Diya",
    });
    expect(okJoin.status).toBe(201);
    const okBody = (await okJoin.json()) as Record<string, unknown>;
    expect(okBody.householdId).toBe(hh.id);
    expect(okBody.inviteCode).toBeUndefined();
    expect(households.size).toBe(1);
  });

  it("verifies Google Play Integrity and enforces connection request blocks & 10/25 rate limits", async () => {
    const redis = createInMemoryRedis();
    const { db, households, users, connections } = createInMemoryDb(authUsers);

    const hhA = await db.createHouseholdWithAdmin({
      displayLabel: "A",
      lifeStage: "couple",
      exactPoint: { lat: 29.5124, lng: -98.5742 },
      publicPoint: { lat: 29.52, lng: -98.58 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "Medical Center",
      userId: USER_A,
      firstName: "Aarav",
      avatarUrl: null,
      phoneE164: "+12105550101",
      ageBracket: "30s",
      hometownName: "Alkapuri, Vadodara, Gujarat",
      hometownDistrict: "Vadodara",
      hometownPoint: { lat: 22.3119, lng: 73.1723 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-11-28T10:00:00.000Z",
    });
    const hhB = await db.createHouseholdWithAdmin({
      displayLabel: "B",
      lifeStage: "couple",
      exactPoint: { lat: 29.6472, lng: -98.4864 },
      publicPoint: { lat: 29.65, lng: -98.49 },
      h3IndexRes7: "874880103ffffff",
      neighborhoodName: "Stone Oak",
      userId: USER_B,
      firstName: "Diya",
      avatarUrl: null,
      phoneE164: "+12105550202",
      ageBracket: "30s",
      hometownName: "Vesu, Surat, Gujarat",
      hometownDistrict: "Surat",
      hometownPoint: { lat: 21.1418, lng: 72.7709 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-11-28T10:00:00.000Z",
    });

    const rsa = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", rsa.privateKey));
    let pkcs8Bin = "";
    for (const b of pkcs8) pkcs8Bin += String.fromCharCode(b);
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(pkcs8Bin)}\n-----END PRIVATE KEY-----`;

    const connBody = {
      recipientId: USER_B,
      icebreakerText: "Kem cho! Live near Medical Center too.",
    };
    const nonce = "0123456789abcdef0123456789abcdef";
    await redis.client.setEx(`auth_nonce:${USER_A}:${nonce}`, 60, "1");
    const payloadHash = await sha256Hex(canonicalizeAttestationPayload(connBody));
    const expectedGoogleNonce = base64UrlEncode(await sha256Bytes(`${nonce}:${payloadHash}`));

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "ya29.mock" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          tokenPayloadExternal: {
            requestDetails: {
              requestPackageName: "app.secondhome.mobile",
              nonce: expectedGoogleNonce,
            },
            appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
            deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
          },
        }),
        { status: 200 },
      );
    };

    const handler = createSendConnectionRequestHandler({
      db,
      redis: redis.client,
      attestation: {
        redis: redis.client,
        mode: "enforce",
        googlePackageName: "app.secondhome.mobile",
        googleServiceAccountJson: JSON.stringify({
          client_email: "play@secondhome.iam.gserviceaccount.com",
          private_key: pem,
        }),
        fetchImpl: mockFetch,
      },
    });

    const okRes = await handler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "android",
            nonce,
            token: "play-integrity-jws",
            payloadHash,
          },
          ...connBody,
        }),
      }),
    );
    expect(okRes.status).toBe(201);
    expect(connections.length).toBe(1);

    // Standard Play Integrity API returns requestDetails.requestHash instead of requestDetails.nonce
    connections.length = 0;
    const stdRedis = createInMemoryRedis();
    const stdNonce = "fedcba9876543210fedcba9876543210";
    const stdConnBody = {
      recipientId: USER_B,
      icebreakerText: "Kem cho! Also from Ahmedabad.",
    };
    await stdRedis.client.setEx(`auth_nonce:${USER_A}:${stdNonce}`, 60, "1");
    const stdPayloadHash = await sha256Hex(canonicalizeAttestationPayload(stdConnBody));
    const expectedStandardHash = base64UrlEncode(
      await sha256Bytes(`${stdNonce}:${stdPayloadHash}`),
    );

    const stdHandler = createSendConnectionRequestHandler({
      db,
      redis: stdRedis.client,
      attestation: {
        redis: stdRedis.client,
        mode: "enforce",
        googlePackageName: "app.secondhome.mobile",
        googleServiceAccountJson: JSON.stringify({
          client_email: "play@secondhome.iam.gserviceaccount.com",
          private_key: pem,
        }),
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("oauth2.googleapis.com")) {
            return new Response(JSON.stringify({ access_token: "ya29.mock" }), { status: 200 });
          }
          return new Response(
            JSON.stringify({
              tokenPayloadExternal: {
                requestDetails: {
                  requestPackageName: "app.secondhome.mobile",
                  requestHash: expectedStandardHash,
                },
                appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
                deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
              },
            }),
            { status: 200 },
          );
        },
      },
    });

    const stdOkRes = await stdHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "android",
            nonce: stdNonce,
            token: "play-integrity-standard-token",
            payloadHash: stdPayloadHash,
          },
          ...stdConnBody,
        }),
      }),
    );
    expect(stdOkRes.status).toBe(201);
    expect(connections.length).toBe(1);

    // Mismatched requestDetails.requestHash must be rejected with 403
    const badStdNonce = "abcdef0123456789abcdef0123456789";
    await stdRedis.client.setEx(`auth_nonce:${USER_A}:${badStdNonce}`, 60, "1");
    const badStdHandler = createSendConnectionRequestHandler({
      db,
      redis: stdRedis.client,
      attestation: {
        redis: stdRedis.client,
        mode: "enforce",
        googlePackageName: "app.secondhome.mobile",
        googleServiceAccountJson: JSON.stringify({
          client_email: "play@secondhome.iam.gserviceaccount.com",
          private_key: pem,
        }),
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("oauth2.googleapis.com")) {
            return new Response(JSON.stringify({ access_token: "ya29.mock" }), { status: 200 });
          }
          return new Response(
            JSON.stringify({
              tokenPayloadExternal: {
                requestDetails: {
                  requestPackageName: "app.secondhome.mobile",
                  requestHash: "wrong-request-hash",
                },
                appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
                deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
              },
            }),
            { status: 200 },
          );
        },
      },
    });

    const badStdRes = await badStdHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "android",
            nonce: badStdNonce,
            token: "play-integrity-standard-token",
            payloadHash: stdPayloadHash,
          },
          ...stdConnBody,
        }),
      }),
    );
    expect(badStdRes.status).toBe(403);
    const badStdJson = (await badStdRes.json()) as { error?: string };
    expect(badStdJson.error).toBe("attestation_failed");
    expect(connections.length).toBe(1);

    // Verify client challenge helpers match server sha256Bytes/base64UrlEncode computation
    const { buildAttestationChallengeInput, hexToBase64Url } =
      await import("../../packages/shared/src/edgeSecurity.ts");
    const clientInput = buildAttestationChallengeInput(stdNonce, stdPayloadHash.toUpperCase());
    expect(clientInput).toBe(`${stdNonce}:${stdPayloadHash.toLowerCase()}`);
    expect(hexToBase64Url(await sha256Hex(clientInput))).toBe(expectedStandardHash);

    // Rate limit test: 10/24h for non-Verified Local -> 11th returns 429
    const rlHandler = createSendConnectionRequestHandler({
      db,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
    });

    connections.length = 0;
    for (let i = 0; i < 9; i++) {
      const n = `rl_nonce_${i}`.padEnd(20, "0");
      await redis.client.setEx(`auth_nonce:${USER_A}:${n}`, 60, "1");
      const r = await rlHandler(
        new Request("https://edge.local/send-connection-request", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: { platform: "android", nonce: n, token: "t", payloadHash },
            ...connBody,
          }),
        }),
      );
      expect(r.status).toBe(201);
      connections.length = 0;
    }

    const n11 = "rl_nonce_11".padEnd(20, "0");
    await redis.client.setEx(`auth_nonce:${USER_A}:${n11}`, 60, "1");
    const r11 = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: n11, token: "t", payloadHash },
          ...connBody,
        }),
      }),
    );
    expect(r11.status).toBe(429);
    expect(r11.headers.get("Retry-After")).toBeTruthy();

    // Mark household A as Verified Local -> limit increases to 25/24h
    const existingHhA = households.get(hhA.id);
    if (existingHhA) {
      existingHhA.is_verified_local = true;
    }
    const n12 = "rl_nonce_12".padEnd(20, "0");
    await redis.client.setEx(`auth_nonce:${USER_A}:${n12}`, 60, "1");
    const r12 = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: n12, token: "t", payloadHash },
          ...connBody,
        }),
      }),
    );
    expect(r12.status).toBe(201);

    // Duplicate pending/accepted connection -> 409
    const nDup = "rl_nonce_dup".padEnd(20, "0");
    await redis.client.setEx(`auth_nonce:${USER_A}:${nDup}`, 60, "1");
    const rDup = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: nDup, token: "t", payloadHash },
          ...connBody,
        }),
      }),
    );
    expect(rDup.status).toBe(409);

    // Blocked household -> 403
    connections.length = 0;
    connections.push({
      id: "00000000-0000-4000-9000-000000000099",
      requester_id: USER_B,
      recipient_id: USER_A,
      status: "blocked",
      created_at: "2026-11-28T10:00:00.000Z",
    });
    const nBlocked = "rl_nonce_blk".padEnd(20, "0");
    await redis.client.setEx(`auth_nonce:${USER_A}:${nBlocked}`, 60, "1");
    const rBlocked = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: nBlocked, token: "t", payloadHash },
          ...connBody,
        }),
      }),
    );
    expect(rBlocked.status).toBe(403);

    // Self-connection & URL in icebreaker -> 400
    const rSelf = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: nBlocked, token: "t", payloadHash },
          recipientId: USER_A,
          icebreakerText: "Hi self",
        }),
      }),
    );
    expect(rSelf.status).toBe(400);

    const rUrl = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: nBlocked, token: "t", payloadHash },
          recipientId: USER_B,
          icebreakerText: "Join me at https://phish.example",
        }),
      }),
    );
    expect(rUrl.status).toBe(400);

    const rFormattedPhone = await rlHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: nBlocked, token: "t", payloadHash },
          recipientId: USER_B,
          icebreakerText: "Call +1 (210) 555 - 1234",
        }),
      }),
    );
    expect(rFormattedPhone.status).toBe(400);
  });

  it("enforces streaming maxBytes, HTTPS Upstash URLs, redirect:error, Google 503 outage, and Apple key enrollment + atomic counter", async () => {
    // 1. Streaming maxBytes without Content-Length -> 413
    const largeStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(200)));
        controller.close();
      },
    });
    const streamReq = new Request("https://edge.local/test", {
      method: "POST",
      body: largeStream,
      duplex: "half",
    } as RequestInit);
    const parsedStream = await parseJsonBody(streamReq, 64);
    expect(parsedStream.ok).toBe(false);
    if (!parsedStream.ok) {
      expect(parsedStream.response.status).toBe(413);
    }

    // 2. Upstash Redis rejects non-HTTPS URLs and passes redirect: "error"
    expect(() => createUpstashRedisClient("http://insecure.upstash.io", "tok")).toThrow();
    let capturedRedirect: RequestRedirect | undefined;
    const secureClient = createUpstashRedisClient(
      "https://secure.upstash.io",
      "tok",
      async (_url, init) => {
        capturedRedirect = init?.redirect;
        return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
      },
    );
    await secureClient.setEx("k", 10, "v");
    expect(capturedRedirect).toBe("error");

    // 3. Google Play Integrity returns 503 on upstream 503
    const redis = createInMemoryRedis();
    const { db, users } = createInMemoryDb(authUsers);
    const hhA = await db.createHouseholdWithAdmin({
      displayLabel: "A",
      lifeStage: "couple",
      exactPoint: { lat: 29.5124, lng: -98.5742 },
      publicPoint: { lat: 29.52, lng: -98.58 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "Medical Center",
      userId: USER_A,
      firstName: "Aarav",
      avatarUrl: null,
      phoneE164: "+12105550101",
      ageBracket: "30s",
      hometownName: "Alkapuri, Vadodara, Gujarat",
      hometownDistrict: "Vadodara",
      hometownPoint: { lat: 22.3119, lng: 73.1723 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-11-28T10:00:00.000Z",
    });
    const hhB = await db.createHouseholdWithAdmin({
      displayLabel: "B",
      lifeStage: "couple",
      exactPoint: { lat: 29.6472, lng: -98.4864 },
      publicPoint: { lat: 29.65, lng: -98.49 },
      h3IndexRes7: "874880103ffffff",
      neighborhoodName: "Stone Oak",
      userId: USER_B,
      firstName: "Diya",
      avatarUrl: null,
      phoneE164: "+12105550202",
      ageBracket: "30s",
      hometownName: "Vesu, Surat, Gujarat",
      hometownDistrict: "Surat",
      hometownPoint: { lat: 21.1418, lng: 72.7709 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-11-28T10:00:00.000Z",
    });
    expect(users.has(USER_A) && hhA.id && hhB.id).toBeTruthy();

    const rsa = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", rsa.privateKey));
    let pkcs8Bin = "";
    for (const b of pkcs8) pkcs8Bin += String.fromCharCode(b);
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(pkcs8Bin)}\n-----END PRIVATE KEY-----`;

    const connBody = { recipientId: USER_B, icebreakerText: "Kem cho!" };
    const payloadHash = await sha256Hex(canonicalizeAttestationPayload(connBody));
    const nOutage = "outage_nonce_12345678";
    await redis.client.setEx(`auth_nonce:${USER_A}:${nOutage}`, 60, "1");

    const outageHandler = createSendConnectionRequestHandler({
      db,
      redis: redis.client,
      attestation: {
        redis: redis.client,
        mode: "enforce",
        googlePackageName: "app.secondhome.mobile",
        googleServiceAccountJson: JSON.stringify({
          client_email: "play@secondhome.iam.gserviceaccount.com",
          private_key: pem,
        }),
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("oauth2.googleapis.com")) {
            return new Response(JSON.stringify({ access_token: "ya29.mock" }), { status: 200 });
          }
          return new Response("Service Unavailable", { status: 503 });
        },
      },
    });
    const outageRes = await outageHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: nOutage, token: "t", payloadHash },
          ...connBody,
        }),
      }),
    );
    expect(outageRes.status).toBe(503);

    // 4. Apple App Attest key enrollment via POST /auth-challenge + X.509 chain + AAGUID + atomic counter
    const derWrap = (tag: number, content: Uint8Array): Uint8Array => {
      const len = content.length;
      const header =
        len < 128
          ? new Uint8Array([tag, len])
          : len < 256
            ? new Uint8Array([tag, 0x81, len])
            : new Uint8Array([tag, 0x82, (len >> 8) & 0xff, len & 0xff]);
      const out = new Uint8Array(header.length + len);
      out.set(header, 0);
      out.set(content, header.length);
      return out;
    };
    const concatAll = (...parts: Uint8Array[]): Uint8Array => {
      const total = parts.reduce((acc, p) => acc + p.length, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const p of parts) {
        out.set(p, off);
        off += p.length;
      }
      return out;
    };
    const buildTestX509Cert = async (params: {
      subjectSpki: Uint8Array;
      issuerPrivateKey: CryptoKey;
      extraExtension?: Uint8Array;
    }): Promise<Uint8Array> => {
      const sigAlg = new Uint8Array([
        0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02,
      ]);
      const serial = new Uint8Array([0x02, 0x01, 0x01]);
      const nameSeq = new Uint8Array([0x30, 0x00]);
      const encAscii = (s: string) => new TextEncoder().encode(s);
      const validity = derWrap(
        0x30,
        concatAll(
          derWrap(0x17, encAscii("250101000000Z")),
          derWrap(0x17, encAscii("350101000000Z")),
        ),
      );
      const tbsChildren = [serial, sigAlg, nameSeq, validity, nameSeq, params.subjectSpki];
      if (params.extraExtension) {
        tbsChildren.push(derWrap(0xa3, derWrap(0x30, params.extraExtension)));
      }
      const tbs = derWrap(0x30, concatAll(...tbsChildren));
      const tbsCopy = new Uint8Array(tbs.byteLength);
      tbsCopy.set(tbs);
      const rawSig = new Uint8Array(
        await crypto.subtle.sign(
          { name: "ECDSA", hash: "SHA-256" },
          params.issuerPrivateKey,
          tbsCopy.buffer,
        ),
      );
      const derSig = rawP256ToDer(rawSig);
      const sigBitString = derWrap(0x03, concatAll(new Uint8Array([0x00]), derSig));
      return derWrap(0x30, concatAll(tbs, sigAlg, sigBitString));
    };

    const rootCaKey = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const rootCaSpki = new Uint8Array(await crypto.subtle.exportKey("spki", rootCaKey.publicKey));
    const rootCaCert = await buildTestX509Cert({
      subjectSpki: rootCaSpki,
      issuerPrivateKey: rootCaKey.privateKey,
    });
    let rootBin = "";
    for (const b of rootCaCert) rootBin += String.fromCharCode(b);
    const rootCaDerBase64 = btoa(rootBin);

    const untrustedKey = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const untrustedSpki = new Uint8Array(
      await crypto.subtle.exportKey("spki", untrustedKey.publicKey),
    );
    const untrustedCert = await buildTestX509Cert({
      subjectSpki: untrustedSpki,
      issuerPrivateKey: untrustedKey.privateKey,
    });

    const ecKey = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const leafSpki = new Uint8Array(await crypto.subtle.exportKey("spki", ecKey.publicKey));
    const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", ecKey.publicKey));
    const xCoord = rawPub.slice(1, 33);
    const yCoord = rawPub.slice(33, 65);
    const credId = await sha256Bytes(rawPub);
    let keyIdBin = "";
    for (const b of credId) keyIdBin += String.fromCharCode(b);
    const keyId = btoa(keyIdBin);

    const enc = new TextEncoder();
    const cborBytes = (b: Uint8Array) => {
      const header =
        b.length < 24
          ? new Uint8Array([0x40 | b.length])
          : b.length < 256
            ? new Uint8Array([0x58, b.length])
            : new Uint8Array([0x59, (b.length >> 8) & 0xff, b.length & 0xff]);
      return concatAll(header, b);
    };
    const cborText = (t: string) => {
      const b = enc.encode(t);
      const out = new Uint8Array(1 + b.length);
      out[0] = 0x60 | b.length;
      out.set(b, 1);
      return out;
    };
    const coseKeyCbor = new Uint8Array([
      0xa5,
      0x01,
      0x02,
      0x03,
      0x26,
      0x20,
      0x01,
      0x21,
      ...cborBytes(xCoord),
      0x22,
      ...cborBytes(yCoord),
    ]);

    const rpIdHash = await sha256Bytes(APPLE_APP_ID);
    const makeAuthData = (aaguidStr: string) => {
      const ad = new Uint8Array(55 + credId.length + coseKeyCbor.length);
      ad.set(rpIdHash, 0);
      ad[32] = 0x41;
      new DataView(ad.buffer).setUint32(33, 0, false);
      ad.set(enc.encode(aaguidStr), 37);
      new DataView(ad.buffer).setUint16(53, credId.length, false);
      ad.set(credId, 55);
      ad.set(coseKeyCbor, 55 + credId.length);
      return ad;
    };

    const challengeHandler = createAuthChallengeHandler({
      db,
      redis: redis.client,
      nowMs: () => Date.UTC(2026, 10, 28),
      attestation: {
        redis: redis.client,
        mode: "enforce",
        appleAppId: APPLE_APP_ID,
        appleRootCaDerBase64: rootCaDerBase64,
        appleEnvironment: "production",
        nowMs: () => Date.UTC(2026, 10, 28),
      },
    });

    // POST /auth-challenge with `{}` issues a nonce (200), but enrollment fields without `action` -> 400
    const emptyPostNonceRes = await challengeHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(emptyPostNonceRes.status).toBe(200);

    const missingActionRes = await challengeHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({ keyId, attestationObject: "abc", nonce: "0123456789abcdef" }),
      }),
    );
    expect(missingActionRes.status).toBe(400);

    // Untrusted x5c chain -> 403
    const badNonce = "bad_nonce_0123456789abcdef";
    await redis.client.setEx(`auth_nonce:${USER_A}:${badNonce}`, 60, "1");
    const prodAuthData = makeAuthData("appattest\0\0\0\0\0\0\0");
    const badCertNonce = await sha256Bytes(concatAll(prodAuthData, await sha256Bytes(badNonce)));
    const badLeafCert = await buildTestX509Cert({
      subjectSpki: leafSpki,
      issuerPrivateKey: untrustedKey.privateKey,
      extraExtension: new Uint8Array([
        0x06,
        0x09,
        0x2a,
        0x86,
        0x48,
        0x86,
        0xf7,
        0x63,
        0x64,
        0x08,
        0x02,
        0x04,
        0x20,
        ...badCertNonce,
      ]),
    });
    const badAttObj = concatAll(
      new Uint8Array([0xa3]),
      cborText("fmt"),
      cborText("apple-appattest"),
      cborText("attStmt"),
      new Uint8Array([0xa1]),
      cborText("x5c"),
      new Uint8Array([0x82]),
      cborBytes(badLeafCert),
      cborBytes(untrustedCert),
      cborText("authData"),
      cborBytes(prodAuthData),
    );
    let badAttBin = "";
    for (const b of badAttObj) badAttBin += String.fromCharCode(b);
    const badRegRes = await challengeHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register_apple_key",
          keyId,
          attestationObject: btoa(badAttBin),
          nonce: badNonce,
        }),
      }),
    );
    expect(badRegRes.status).toBe(403);

    // Sandbox AAGUID in production mode -> 403
    const sandboxNonce = "sbx_nonce_0123456789abcdef";
    await redis.client.setEx(`auth_nonce:${USER_A}:${sandboxNonce}`, 60, "1");
    const sandboxAuthData = makeAuthData("appattestdevelop");
    const sandboxCertNonce = await sha256Bytes(
      concatAll(sandboxAuthData, await sha256Bytes(sandboxNonce)),
    );
    const sandboxLeafCert = await buildTestX509Cert({
      subjectSpki: leafSpki,
      issuerPrivateKey: rootCaKey.privateKey,
      extraExtension: new Uint8Array([
        0x06,
        0x09,
        0x2a,
        0x86,
        0x48,
        0x86,
        0xf7,
        0x63,
        0x64,
        0x08,
        0x02,
        0x04,
        0x20,
        ...sandboxCertNonce,
      ]),
    });
    const sandboxAttObj = concatAll(
      new Uint8Array([0xa3]),
      cborText("fmt"),
      cborText("apple-appattest"),
      cborText("attStmt"),
      new Uint8Array([0xa1]),
      cborText("x5c"),
      new Uint8Array([0x82]),
      cborBytes(sandboxLeafCert),
      cborBytes(rootCaCert),
      cborText("authData"),
      cborBytes(sandboxAuthData),
    );
    let sbxBin = "";
    for (const b of sandboxAttObj) sbxBin += String.fromCharCode(b);
    const sbxRegRes = await challengeHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register_apple_key",
          keyId,
          attestationObject: btoa(sbxBin),
          nonce: sandboxNonce,
        }),
      }),
    );
    expect(sbxRegRes.status).toBe(403);

    // Valid production chain + AAGUID -> 201
    const regNonce = "reg_nonce_0123456789abcdef";
    await redis.client.setEx(`auth_nonce:${USER_A}:${regNonce}`, 60, "1");
    const certNonce = await sha256Bytes(concatAll(prodAuthData, await sha256Bytes(regNonce)));
    const validLeafCert = await buildTestX509Cert({
      subjectSpki: leafSpki,
      issuerPrivateKey: rootCaKey.privateKey,
      extraExtension: new Uint8Array([
        0x06,
        0x09,
        0x2a,
        0x86,
        0x48,
        0x86,
        0xf7,
        0x63,
        0x64,
        0x08,
        0x02,
        0x04,
        0x20,
        ...certNonce,
      ]),
    });
    const attObj = concatAll(
      new Uint8Array([0xa3]),
      cborText("fmt"),
      cborText("apple-appattest"),
      cborText("attStmt"),
      new Uint8Array([0xa1]),
      cborText("x5c"),
      new Uint8Array([0x82]),
      cborBytes(validLeafCert),
      cborBytes(rootCaCert),
      cborText("authData"),
      cborBytes(prodAuthData),
    );
    let attBin = "";
    for (const b of attObj) attBin += String.fromCharCode(b);

    const regRes = await challengeHandler(
      new Request("https://edge.local/auth-challenge", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register_apple_key",
          keyId,
          attestationObject: btoa(attBin),
          nonce: regNonce,
        }),
      }),
    );
    expect(regRes.status).toBe(201);

    // Atomic counter advance: 1 succeeds, re-advancing to 1 fails
    const redisKey = `app_attest_key:${USER_A}:${keyId}`;
    expect(await redis.client.compareAndAdvanceCounter(redisKey, 1, 3600)).toBe(true);
    expect(await redis.client.compareAndAdvanceCounter(redisKey, 1, 3600)).toBe(false);

    // Base64URL unpadded keyId resolves to the same canonical Redis key as padded Base64
    const keyIdUrlSafe = keyId.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const followUpNonce = "followup_nonce_12345678";
    await redis.client.setEx(`auth_nonce:${USER_A}:${followUpNonce}`, 60, "1");
    const assertBody = { recipientId: USER_B, icebreakerText: "Kem cho!" };
    const assertPayloadHash = await sha256Hex(canonicalizeAttestationPayload(assertBody));
    const assertAuthData = new Uint8Array(37);
    assertAuthData.set(rpIdHash, 0);
    assertAuthData[32] = 0x01;
    new DataView(assertAuthData.buffer).setUint32(33, 2, false);
    const assertClientHash = await sha256Bytes(`${followUpNonce}:${assertPayloadHash}`);
    const assertSigned = concatAll(assertAuthData, assertClientHash);
    const assertRawSig = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, ecKey.privateKey, assertSigned),
    );
    const assertToken = encodeAppleAssertionCbor(assertAuthData, rawP256ToDer(assertRawSig));
    const appleConnHandler = createSendConnectionRequestHandler({
      db,
      redis: redis.client,
      attestation: {
        redis: redis.client,
        mode: "enforce",
        appleAppId: APPLE_APP_ID,
      },
    });
    const urlSafeRes = await appleConnHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "ios",
            nonce: followUpNonce,
            token: assertToken,
            keyId: keyIdUrlSafe,
            payloadHash: assertPayloadHash,
          },
          ...assertBody,
        }),
      }),
    );
    expect(urlSafeRes.status).toBe(201);

    // Phone unique constraint (users_phone_e164_key) maps to 409 phone_already_in_use
    const phoneConflictDb: EdgeDbAdapter = {
      ...db,
      async getUserProfile() {
        return null;
      },
      async createHouseholdWithAdmin() {
        const err = new Error("duplicate") as Error & { code?: string; details?: string };
        err.code = "23505";
        err.details = "Key (phone_e164)=(+12105550101) already exists. users_phone_e164_key";
        throw err;
      },
    };
    const phoneConflictNonce = "phone_conflict_nonce_1234";
    await redis.client.setEx(`auth_nonce:${USER_A}:${phoneConflictNonce}`, 60, "1");
    const createBody = {
      gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 10 },
      hometownLocationId: "vadodara-alkapuri",
      firstName: "Aarav",
    };
    const createHash = await sha256Hex(canonicalizeAttestationPayload(createBody));
    const phoneConflictHandler = createCreateHouseholdHandler({
      db: phoneConflictDb,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      latLngToH3Res7: () => "874880102ffffff",
    });
    const phoneConflictRes = await phoneConflictHandler(
      new Request("https://edge.local/create-household", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "android",
            nonce: phoneConflictNonce,
            token: "t",
            payloadHash: createHash,
          },
          ...createBody,
        }),
      }),
    );
    expect(phoneConflictRes.status).toBe(409);
    expect(await phoneConflictRes.json()).toMatchObject({ error: "phone_already_in_use" });

    // 5. DB read failure in send-connection-request maps to 503 service_unavailable
    const failingDb: EdgeDbAdapter = {
      ...db,
      async getUserProfile() {
        throw new Error("DB read timeout");
      },
    };
    const dbErrNonce = "dberr_nonce_1234567890";
    await redis.client.setEx(`auth_nonce:${USER_A}:${dbErrNonce}`, 60, "1");
    const dbErrHandler = createSendConnectionRequestHandler({
      db: failingDb,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
    });
    const dbErrRes = await dbErrHandler(
      new Request("https://edge.local/send-connection-request", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: { platform: "android", nonce: dbErrNonce, token: "t", payloadHash },
          ...connBody,
        }),
      }),
    );
    expect(dbErrRes.status).toBe(503);
  });
});

describe("map-query handler (Step 3.2)", () => {
  const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
  it("enforces auth, 30 req/min sliding-window rate limit, radius clamping, and fail-closed Redis", async () => {
    const redis = createInMemoryRedis(1_700_000_000_000);
    let nowMs = 1_700_000_000_000;
    const { db } = createInMemoryDb({ "jwt-a": { id: TEST_USER_ID, phone: "+12105550101" } });
    let lastQueryParams: Parameters<EdgeDbAdapter["findMatchingHouseholds"]>[1] | null = null;
    const spyDb: EdgeDbAdapter = {
      ...db,
      async findMatchingHouseholds(_jwt, params) {
        lastQueryParams = params;
        return [
          {
            household_id: "hh-1",
            display_label: "Patel Family",
            life_stage: "family_young_kids",
            neighborhood_name: "Stone Oak",
            is_verified_local: true,
            public_lng: -98.5,
            public_lat: 29.6,
            distance_meters: 1200,
            members: [],
          },
        ];
      },
    };

    const handler = createMapQueryHandler({
      db: spyDb,
      redis: redis.client,
      nowMs: () => nowMs,
    });

    // Method check
    const getRes = await handler(new Request("https://edge.local/map-query", { method: "GET" }));
    expect(getRes.status).toBe(405);

    // Missing JWT
    const noAuthRes = await handler(
      new Request("https://edge.local/map-query", { method: "POST" }),
    );
    expect(noAuthRes.status).toBe(401);

    // Invalid payload: hometownRadiusMeters without hometown coords
    const badRes = await handler(
      new Request("https://edge.local/map-query", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          currentLng: -98.5742,
          currentLat: 29.5124,
          currentRadiusMeters: 16_093,
          hometownRadiusMeters: 24_140,
        }),
      }),
    );
    expect(badRes.status).toBe(400);

    // Valid request with oversized radii -> clamped to 40,233 m and 80,467 m
    const okRes = await handler(
      new Request("https://edge.local/map-query", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          currentLng: -98.5742,
          currentLat: 29.5124,
          currentRadiusMeters: 99_999,
          hometownLng: 72.5714,
          hometownLat: 23.0225,
          hometownRadiusMeters: 250_000,
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-RateLimit-Limit")).toBe("30");
    expect(lastQueryParams).toMatchObject({
      currentRadiusMeters: 40_233,
      hometownRadiusMeters: 80_467,
    });

    // 28 more requests succeed (1 invalid + 1 valid + 28 = 30 within 60s), 31st returns 429
    for (let i = 0; i < 28; i++) {
      const r = await handler(
        new Request("https://edge.local/map-query", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            currentLng: -98.5742,
            currentLat: 29.5124,
            currentRadiusMeters: 16_093,
            hometownRadiusMeters: null,
          }),
        }),
      );
      expect(r.status).toBe(200);
    }

    const limitedRes = await handler(
      new Request("https://edge.local/map-query", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          currentLng: -98.5742,
          currentLat: 29.5124,
          currentRadiusMeters: 16_093,
          hometownRadiusMeters: null,
        }),
      }),
    );
    expect(limitedRes.status).toBe(429);
    expect(Number(limitedRes.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    expect(await limitedRes.json()).toMatchObject({ error: "rate_limit_exceeded" });

    // Advance clock past 60s -> allowed again
    nowMs += 61_000;
    const afterWindowRes = await handler(
      new Request("https://edge.local/map-query", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          currentLng: -98.5742,
          currentLat: 29.5124,
          currentRadiusMeters: 16_093,
          hometownRadiusMeters: null,
        }),
      }),
    );
    expect(afterWindowRes.status).toBe(200);

    // Redis outage -> 503 fail-closed
    const failingRedisHandler = createMapQueryHandler({
      db: spyDb,
      redis: {
        async slidingWindowLimit() {
          throw new Error("Redis down");
        },
      },
    });
    const outRes = await failingRedisHandler(
      new Request("https://edge.local/map-query", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          currentLng: -98.5742,
          currentLat: 29.5124,
          currentRadiusMeters: 16_093,
        }),
      }),
    );
    expect(outRes.status).toBe(503);
  });
});

describe("web-h3-density handler (Step 3.2)", () => {
  const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
  it("enforces 10 req/min per-IP rate limit, hashes IPs in Redis, filters districts, and keeps k >= 2", async () => {
    const redis = createInMemoryRedis(1_700_000_000_000);
    const seenKeys: string[] = [];
    const trackedRedis = {
      async slidingWindowLimit(key: string, limit: number, windowSeconds: number, ts?: number) {
        seenKeys.push(key);
        return redis.client.slidingWindowLimit(key, limit, windowSeconds, ts);
      },
    };
    const { db } = createInMemoryDb({ "jwt-a": { id: TEST_USER_ID, phone: "+12105550101" } });
    const mockDb: EdgeDbAdapter = {
      ...db,
      async getWebH3Density(options) {
        const rows = [
          { h3_index_res7: "874880102ffffff", hometown_district: "Ahmedabad", household_count: 5 },
          { h3_index_res7: "874880103ffffff", hometown_district: "Vadodara", household_count: 1 }, // defensive strip
          { h3_index_res7: "874880104ffffff", hometown_district: "Surat", household_count: 3 },
        ];
        return options?.district
          ? rows.filter((r) => r.hometown_district === options.district)
          : rows;
      },
    };

    const handler = createWebH3DensityHandler({ db: mockDb, redis: trackedRedis });

    // Method check
    expect(
      (await handler(new Request("https://edge.local/web-h3-density", { method: "POST" }))).status,
    ).toBe(405);

    // 10 requests from IP 1 succeed; row with household_count < 2 is stripped
    for (let i = 0; i < 10; i++) {
      const res = await handler(
        new Request("https://edge.local/web-h3-density?district=Ahmedabad", {
          method: "GET",
          headers: { "cf-connecting-ip": "203.0.113.42" },
        }),
      );
      expect(res.status).toBe(200);
      if (i === 0) {
        const body = (await res.json()) as {
          count: number;
          cells: Array<{ household_count: number }>;
        };
        expect(body.count).toBe(1);
        expect(body.cells[0]?.household_count).toBeGreaterThanOrEqual(2);
      }
    }

    // 11th request from same IP (including IPv4-mapped IPv6) -> 429
    const blockedRes = await handler(
      new Request("https://edge.local/web-h3-density", {
        method: "GET",
        headers: { "x-forwarded-for": "[::ffff:203.0.113.42]:54321, 10.0.0.1" },
      }),
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    // Different IP has an independent bucket
    const otherIpRes = await handler(
      new Request("https://edge.local/web-h3-density", {
        method: "GET",
        headers: { "x-real-ip": "198.51.100.7" },
      }),
    );
    expect(otherIpRes.status).toBe(200);
    const otherBody = (await otherIpRes.json()) as {
      count: number;
      cells: Array<{ household_count: number }>;
    };
    expect(otherBody.count).toBe(2);
    expect(otherBody.cells.every((c) => c.household_count >= 2)).toBe(true);

    // Raw IP never stored in Redis keys
    expect(seenKeys.every((k) => !k.includes("203.0.113.42") && !k.includes("198.51.100.7"))).toBe(
      true,
    );

    // Redis outage -> 503 fail-closed
    const failingHandler = createWebH3DensityHandler({
      db: mockDb,
      redis: {
        async slidingWindowLimit() {
          throw new Error("Redis down");
        },
      },
    });
    expect(
      (await failingHandler(new Request("https://edge.local/web-h3-density", { method: "GET" })))
        .status,
    ).toBe(503);
  });

  it("uses trusted web proxy visitor IP for rate limits and returns cell_totals only when unfiltered", async () => {
    const redis = createInMemoryRedis(1_700_000_000_000);
    const { db } = createInMemoryDb({});
    const mockDb: EdgeDbAdapter = {
      ...db,
      async getWebH3Density(options) {
        const rows = [
          { h3_index_res7: "874880102ffffff", hometown_district: "Ahmedabad", household_count: 2 },
          { h3_index_res7: "874880102ffffff", hometown_district: "Vadodara", household_count: 2 },
        ];
        return options?.district
          ? rows.filter((r) => r.hometown_district === options.district)
          : rows;
      },
      async getWebH3CellTotals() {
        return [
          { h3_index_res7: "874880102ffffff", household_count: 3 },
          { h3_index_res7: "874880109ffffff", household_count: 1 }, // defensive strip
        ];
      },
    };

    const handler = createWebH3DensityHandler({
      db: mockDb,
      redis: redis.client,
      trustedProxySecret: "web-proxy-secret",
    });

    // Exhaust visitor A's bucket via trusted proxy headers (server IP stays 10.0.0.5)
    for (let i = 0; i < 10; i++) {
      const res = await handler(
        new Request("https://edge.local/web-h3-density", {
          method: "GET",
          headers: {
            "cf-connecting-ip": "10.0.0.5",
            "x-secondhome-proxy-secret": "web-proxy-secret",
            "x-secondhome-client-ip": "203.0.113.10",
          },
        }),
      );
      expect(res.status).toBe(200);
      if (i === 0) {
        const body = (await res.json()) as {
          cells: Array<{ household_count: number }>;
          cell_totals?: Array<{ h3_index_res7: string; household_count: number }>;
        };
        expect(body.cell_totals).toEqual([
          { h3_index_res7: "874880102ffffff", household_count: 3 },
        ]);
      }
    }

    // 11th request for visitor A -> 429
    const blockedA = await handler(
      new Request("https://edge.local/web-h3-density", {
        method: "GET",
        headers: {
          "cf-connecting-ip": "10.0.0.5",
          "x-secondhome-proxy-secret": "web-proxy-secret",
          "x-secondhome-client-ip": "203.0.113.10",
        },
      }),
    );
    expect(blockedA.status).toBe(429);

    // Visitor B behind the same web server IP still succeeds (independent bucket),
    // and district-filtered responses omit cell_totals.
    const visitorB = await handler(
      new Request("https://edge.local/web-h3-density?district=Vadodara", {
        method: "GET",
        headers: {
          "cf-connecting-ip": "10.0.0.5",
          "x-secondhome-proxy-secret": "web-proxy-secret",
          "x-secondhome-client-ip": "198.51.100.22",
        },
      }),
    );
    expect(visitorB.status).toBe(200);
    const bodyB = (await visitorB.json()) as {
      cells: Array<{ household_count: number }>;
      cell_totals?: unknown;
    };
    expect(bodyB.cells).toHaveLength(1);
    expect(bodyB.cell_totals).toBeUndefined();

    // Untrusted caller spoofing x-secondhome-client-ip for visitor A is ignored and uses cf-connecting-ip
    const spoofed = await handler(
      new Request("https://edge.local/web-h3-density", {
        method: "GET",
        headers: {
          "cf-connecting-ip": "198.51.100.99",
          "x-secondhome-proxy-secret": "wrong-secret",
          "x-secondhome-client-ip": "203.0.113.10",
        },
      }),
    );
    expect(spoofed.status).toBe(200);
  });
});

describe("send-sms-otp handler (Step 3.2)", () => {
  const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
  it("enforces attestation + 3/hr per-phone & per-device limits with rollback on secondary denial", async () => {
    const redis = createInMemoryRedis(1_700_000_000_000);
    let nowMs = 1_700_000_000_000;
    const { db } = createInMemoryDb({ "jwt-a": { id: TEST_USER_ID, phone: "+12105550101" } });
    let otpCalls = 0;
    const spyDb: EdgeDbAdapter = {
      ...db,
      async triggerPhoneChangeOtp() {
        otpCalls++;
        return { ok: true };
      },
    };

    const trackedDualKeys: string[] = [];
    const trackedRedis = {
      async dualSlidingWindowLimit(
        primaryKey: string,
        secondaryKey: string,
        primaryLimit: number,
        secondaryLimit: number,
        windowSeconds: number,
        ts?: number,
      ) {
        trackedDualKeys.push(primaryKey, secondaryKey);
        return redis.client.dualSlidingWindowLimit(
          primaryKey,
          secondaryKey,
          primaryLimit,
          secondaryLimit,
          windowSeconds,
          ts,
        );
      },
    };

    const handler = createSendSmsOtpHandler({
      db: spyDb,
      redis: trackedRedis,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      nowMs: () => nowMs,
    });

    const sendOtp = async (
      phone: string,
      keyId: string,
      nonce: string,
      platform: "ios" | "android" = "ios",
    ) => {
      await redis.client.setEx(`auth_nonce:${TEST_USER_ID}:${nonce}`, 60, "1");
      const bodyWithoutAttestation = { phone };
      const payloadHash = await sha256Hex(canonicalizeAttestationPayload(bodyWithoutAttestation));
      return handler(
        new Request("https://edge.local/send-sms-otp", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: {
              platform,
              nonce,
              token: "t",
              keyId,
              payloadHash,
            },
            phone,
          }),
        }),
      );
    };

    // Missing auth -> 401
    expect(
      (await handler(new Request("https://edge.local/send-sms-otp", { method: "POST" }))).status,
    ).toBe(401);

    // Bad phone -> 400
    expect(
      (
        await handler(
          new Request("https://edge.local/send-sms-otp", {
            method: "POST",
            headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
            body: JSON.stringify({
              attestation: {
                platform: "ios",
                nonce: "bad_phone_nonce_1234",
                token: "t",
                keyId: "dev-1",
                payloadHash: "a".repeat(64),
              },
              phone: "2105550101",
            }),
          }),
        )
      ).status,
    ).toBe(400);

    // Missing nonce -> 403
    const missingNonceHash = await sha256Hex(
      canonicalizeAttestationPayload({ phone: "+12105550101" }),
    );
    const missingNonceRes = await handler(
      new Request("https://edge.local/send-sms-otp", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "ios",
            nonce: "missing_nonce_123456",
            token: "t",
            keyId: "dev-1",
            payloadHash: missingNonceHash,
          },
          phone: "+12105550101",
        }),
      }),
    );
    expect(missingNonceRes.status).toBe(403);

    // 3 sends for phone1 across 3 devices -> all succeed
    expect((await sendOtp("+12105550101", "dev-1", "otp_nonce_1_123456")).status).toBe(200);
    expect((await sendOtp("+12105550101", "dev-2", "otp_nonce_2_123456")).status).toBe(200);
    expect((await sendOtp("+12105550101", "dev-3", "otp_nonce_3_123456")).status).toBe(200);
    expect(otpCalls).toBe(3);

    // 4th send for phone1 from a 4th device -> 429 (per-phone limit)
    const phoneLimitRes = await sendOtp("+12105550101", "dev-4", "otp_nonce_4_123456");
    expect(phoneLimitRes.status).toBe(429);
    expect(Number(phoneLimitRes.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    // Exhaust dev-5 with 3 different phones, then verify a 4th phone on dev-5 is blocked
    // AND does NOT burn that 4th phone's quota (rollback via zRem).
    expect((await sendOtp("+12105550201", "dev-5", "otp_nonce_5_123456")).status).toBe(200);
    expect((await sendOtp("+12105550202", "dev-5", "otp_nonce_6_123456")).status).toBe(200);
    expect((await sendOtp("+12105550203", "dev-5", "otp_nonce_7_123456")).status).toBe(200);
    expect((await sendOtp("+12105550204", "dev-5", "otp_nonce_8_123456")).status).toBe(429);

    // Now +12105550204 from a fresh device dev-6 should still have all 3 attempts left
    expect((await sendOtp("+12105550204", "dev-6", "otp_nonce_9_123456")).status).toBe(200);
    expect((await sendOtp("+12105550204", "dev-7", "otp_nonce_10_12345")).status).toBe(200);
    expect((await sendOtp("+12105550204", "dev-8", "otp_nonce_11_12345")).status).toBe(200);
    expect((await sendOtp("+12105550204", "dev-9", "otp_nonce_12_12345")).status).toBe(429);

    // Advance clock past 1 hour -> phone1 allowed again
    nowMs += 3_601_000;
    expect((await sendOtp("+12105550101", "dev-1", "otp_nonce_13_12345")).status).toBe(200);

    // Raw phone number never appears in rate-limit Redis keys
    expect(trackedDualKeys.length).toBeGreaterThan(0);
    for (const key of trackedDualKeys) {
      expect(key).not.toContain("2105550101");
      expect(key).not.toContain("2105550204");
    }

    // iOS base64 vs base64url keyId spellings share the same canonical device bucket
    expect((await sendOtp("+12105550301", "ab+cd/ef", "otp_nonce_b64_1_123")).status).toBe(200);
    expect((await sendOtp("+12105550302", "ab-cd_ef", "otp_nonce_b64_2_123")).status).toBe(200);
    expect((await sendOtp("+12105550303", "ab+cd/ef", "otp_nonce_b64_3_123")).status).toBe(200);
    expect((await sendOtp("+12105550304", "ab-cd_ef", "otp_nonce_b64_4_123")).status).toBe(429);

    // Android ignores client-supplied keyId rotation (keyed by authenticated user)
    expect((await sendOtp("+12105550401", "rot-1", "otp_nonce_and_1_123", "android")).status).toBe(
      200,
    );
    expect((await sendOtp("+12105550402", "rot-2", "otp_nonce_and_2_123", "android")).status).toBe(
      200,
    );
    expect((await sendOtp("+12105550403", "rot-3", "otp_nonce_and_3_123", "android")).status).toBe(
      200,
    );
    expect((await sendOtp("+12105550404", "rot-4", "otp_nonce_and_4_123", "android")).status).toBe(
      429,
    );

    // Upstream triggerPhoneChangeOtp error preserves status + rate-limit headers
    const upstreamErrHandler = createSendSmsOtpHandler({
      db: {
        ...db,
        async triggerPhoneChangeOtp() {
          return {
            ok: false,
            status: 422,
            error: "invalid_phone_request",
            message: "Unable to send verification code to this phone number.",
          };
        },
      },
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      nowMs: () => nowMs,
    });
    await redis.client.setEx(`auth_nonce:${TEST_USER_ID}:otp_nonce_14_12345`, 60, "1");
    const errHash = await sha256Hex(canonicalizeAttestationPayload({ phone: "+12105550999" }));
    const upstreamErrRes = await upstreamErrHandler(
      new Request("https://edge.local/send-sms-otp", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "ios",
            nonce: "otp_nonce_14_12345",
            token: "t",
            keyId: "dev-9",
            payloadHash: errHash,
          },
          phone: "+12105550999",
        }),
      }),
    );
    expect(upstreamErrRes.status).toBe(422);
    expect(upstreamErrRes.headers.get("X-RateLimit-Limit")).toBe("3");

    // Redis outage -> 503 fail-closed
    const redisErrHandler = createSendSmsOtpHandler({
      db: spyDb,
      redis: {
        async dualSlidingWindowLimit() {
          throw new Error("Redis down");
        },
      },
      attestation: { redis: redis.client, mode: "dev_bypass" },
      nowMs: () => nowMs,
    });
    await redis.client.setEx(`auth_nonce:${TEST_USER_ID}:otp_nonce_15_12345`, 60, "1");
    const redisErrRes = await redisErrHandler(
      new Request("https://edge.local/send-sms-otp", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          attestation: {
            platform: "ios",
            nonce: "otp_nonce_15_12345",
            token: "t",
            keyId: "dev-9",
            payloadHash: errHash,
          },
          phone: "+12105550999",
        }),
      }),
    );
    expect(redisErrRes.status).toBe(503);
  });
});

describe("Step 3.3 Edge Function handlers", () => {
  const USER_A = "11111111-1111-4111-8111-111111111111";
  const authUsers: Record<string, AuthUser> = {
    "jwt-a": { id: USER_A, phone: "+12105550101" },
  };

  it("blurred-preview enforces IP rate limit, San Antonio geofence, hometown lookup, radius clamps, and zero PII leakage", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb(authUsers);
    let capturedParams: Parameters<EdgeDbAdapter["getBlurredMatchPreview"]>[0] | null = null;
    const spyDb = {
      ...db,
      async getBlurredMatchPreview(params: Parameters<EdgeDbAdapter["getBlurredMatchPreview"]>[0]) {
        capturedParams = params;
        return {
          exactMatchCount: 2,
          nearby2MiCount: 1,
          totalCount: 5,
          usedAllGujaratFallback: true,
          effectiveRadiusMeters: 24_140.16,
          blurredPins: [{ public_lat: 29.512, public_lng: -98.574, member_count: 2 }],
        };
      },
    };

    const handler = createBlurredPreviewHandler({
      db: spyDb,
      redis: redis.client,
      nowMs: () => 1_700_000_000_000,
    });

    // Outside San Antonio -> 422 waitlistEligible
    const outsideRes = await handler(
      new Request("https://edge.local/blurred-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({
          currentLat: 30.2672,
          currentLng: -97.7431,
          hometownLocationId: "vadodara-alkapuri",
        }),
      }),
    );
    expect(outsideRes.status).toBe(422);
    const outsideBody = (await outsideRes.json()) as { error: string; waitlistEligible?: boolean };
    expect(outsideBody.error).toBe("outside_san_antonio");
    expect(outsideBody.waitlistEligible).toBe(true);

    // Unknown hometownLocationId -> 400
    const badHometownRes = await handler(
      new Request("https://edge.local/blurred-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({
          currentLat: 29.5124,
          currentLng: -98.5742,
          hometownLocationId: "unknown-town",
        }),
      }),
    );
    expect(badHometownRes.status).toBe(400);

    // Coordinate-only hometown selector without hometownRadiusMeters -> defaults to 24_140.16
    const coordRes = await handler(
      new Request("https://edge.local/blurred-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.11" },
        body: JSON.stringify({
          currentLat: 29.5124,
          currentLng: -98.5742,
          hometownLat: 22.3119,
          hometownLng: 73.1723,
        }),
      }),
    );
    expect(coordRes.status).toBe(200);
    expect(capturedParams).toEqual({
      currentLng: -98.5742,
      currentLat: 29.5124,
      currentRadiusMeters: 16_093.44,
      hometownLng: 73.1723,
      hometownLat: 22.3119,
      hometownRadiusMeters: 24_140.16,
    });

    // Valid request with oversized radii -> clamped + dynamic zoom fallback + no PII
    const okRes = await handler(
      new Request("https://edge.local/blurred-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({
          currentLat: 29.5124,
          currentLng: -98.5742,
          currentRadiusMeters: 200_000,
          hometownLocationId: "vadodara-alkapuri",
          hometownRadiusMeters: 500_000,
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(capturedParams).toEqual({
      currentLng: -98.5742,
      currentLat: 29.5124,
      currentRadiusMeters: 40_233,
      hometownLng: 73.1723,
      hometownLat: 22.3119,
      hometownRadiusMeters: 80_467,
    });
    const okText = await okRes.text();
    expect(okText).not.toContain("household_id");
    expect(okText).not.toContain("user_id");
    expect(okText).not.toContain("phone_e164");
    expect(okText).not.toContain("exact_current_geog");
    const okBody = JSON.parse(okText) as {
      usedAllGujaratFallback: boolean;
      blurredPins: Array<{ public_lat: number; public_lng: number; member_count: number }>;
    };
    expect(okBody.usedAllGujaratFallback).toBe(true);
    expect(okBody.blurredPins).toHaveLength(1);

    // Exhaust 10 req/min limit for this IP
    for (let i = 0; i < 7; i++) {
      const r = await handler(
        new Request("https://edge.local/blurred-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
          body: JSON.stringify({ currentLat: 29.5124, currentLng: -98.5742 }),
        }),
      );
      expect(r.status).toBe(200);
    }
    const limitedRes = await handler(
      new Request("https://edge.local/blurred-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ currentLat: 29.5124, currentLng: -98.5742 }),
      }),
    );
    expect(limitedRes.status).toBe(429);
  });

  it("gps-heartbeat enforces attestation, anti-spoofing, impossible travel lock, and records Verified Local & Hometown Visit heartbeats", async () => {
    const redis = createInMemoryRedis();
    let nowMs = 1_700_000_000_000;
    const { db, households, users } = createInMemoryDb(authUsers);

    const householdId = "hh-hb-1";
    households.set(householdId, {
      id: householdId,
      display_label: "Patel Family",
      life_stage: "family_young_kids",
      exact_current_geog: encodeEwkbPoint(-98.5742, 29.5124),
      public_current_geog: encodeEwkbPoint(-98.58, 29.52),
      h3_index_res7: "874880102ffffff",
      neighborhood_name: "Medical Center",
      invite_code: "invitehb1234",
      is_verified_local: false,
    });
    users.set(USER_A, {
      id: USER_A,
      household_id: householdId,
      status: "active",
      last_verified_at: new Date(nowMs - 8 * 86_400_000).toISOString(),
    });

    const recordedHeartbeats: Array<{
      heartbeatType: string;
      distanceMeters: number;
      recordedAt: string;
    }> = [];
    let isVerifiedLocalState = false;
    let isHometownVisitState = false;

    const spyDb: EdgeDbAdapter = {
      ...db,
      async getUserHometownPoint() {
        return { lat: 22.3072, lng: 73.1812 };
      },
      async getUserTrustFlags() {
        return {
          isVerifiedLocal: isVerifiedLocalState,
          isHometownVisitVerified: isHometownVisitState,
        };
      },
      async recordGpsHeartbeat(input) {
        recordedHeartbeats.push({
          heartbeatType: input.heartbeatType,
          distanceMeters: input.distanceMeters,
          recordedAt: input.recordedAt,
        });
        if (input.heartbeatType === "san_antonio_local") {
          isVerifiedLocalState = true;
        }
        if (input.heartbeatType === "hometown_visit") {
          isHometownVisitState = true;
        }
        return {
          isVerifiedLocal: isVerifiedLocalState,
          isHometownVisitVerified: isHometownVisitState,
        };
      },
    };

    const handler = createGpsHeartbeatHandler({
      db: spyDb,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      nowMs: () => nowMs,
    });

    const sendHeartbeat = async (
      nonce: string,
      gps: { lat: number; lng: number; accuracyMeters?: number; mocked?: boolean },
    ) => {
      await redis.client.setEx(`auth_nonce:${USER_A}:${nonce}`, 60, "1");
      const payloadWithoutAttestation = { gps };
      const payloadHash = await sha256Hex(
        canonicalizeAttestationPayload(payloadWithoutAttestation),
      );
      return handler(
        new Request("https://edge.local/gps-heartbeat", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: {
              platform: "ios",
              nonce,
              token: "t",
              keyId: "k1",
              payloadHash,
            },
            gps,
          }),
        }),
      );
    };

    // Unauthenticated -> 401
    const unauth = await handler(
      new Request("https://edge.local/gps-heartbeat", { method: "POST" }),
    );
    expect(unauth.status).toBe(401);

    // Mock GPS -> 403
    const mockRes = await sendHeartbeat("hb_nonce_1_123456", {
      lat: 29.5124,
      lng: -98.5742,
      accuracyMeters: 10,
      mocked: true,
    });
    expect(mockRes.status).toBe(403);
    expect(((await mockRes.json()) as { error: string }).error).toBe("mock_gps_detected");

    // Precision anomaly -> 403 and quarantines active account
    const coarseRes = await sendHeartbeat("hb_nonce_2_123456", {
      lat: 29,
      lng: -98.5742,
      accuracyMeters: 10,
    });
    expect(coarseRes.status).toBe(403);
    expect(((await coarseRes.json()) as { error: string }).error).toBe(
      "coordinate_precision_anomaly",
    );
    expect(users.get(USER_A)?.status).toBe("quarantined");
    // Restore active status for remaining heartbeat flow assertions
    users.get(USER_A)!.status = "active";

    // Missing accuracy metadata -> 403 and quarantined
    const noAccRes = await sendHeartbeat("hb_nonce_2a_12345", {
      lat: 29.5124,
      lng: -98.5742,
    });
    expect(noAccRes.status).toBe(403);
    expect(((await noAccRes.json()) as { error: string }).error).toBe(
      "coordinate_precision_anomaly",
    );
    expect(users.get(USER_A)?.status).toBe("quarantined");
    users.get(USER_A)!.status = "active";

    // Low-decimal non-integer coordinates with valid accuracyMeters (e.g. JS dropped trailing zeros) -> allowed per docs/04 §3B
    const lowDecRes = await sendHeartbeat("hb_nonce_2b_12345", {
      lat: 29.51,
      lng: -98.57,
      accuracyMeters: 10,
      mocked: false,
    });
    expect(lowDecRes.status).toBe(200);
    expect(users.get(USER_A)?.status).toBe("active");

    // Valid San Antonio local heartbeat within 15 mi -> recorded: true
    const saRes = await sendHeartbeat("hb_nonce_3_123456", {
      lat: 29.5201,
      lng: -98.5799,
      accuracyMeters: 12,
      mocked: false,
    });
    expect(saRes.status).toBe(200);
    expect(await saRes.json()).toEqual({
      recorded: true,
      heartbeatType: "san_antonio_local",
      isVerifiedLocal: true,
      isHometownVisitVerified: false,
    });

    // Advance 20 hours (> 600 mph not triggered for Gujarat flight) -> Hometown Visit within 25 mi
    nowMs += 20 * 3_600 * 1000;
    const gujaratRes = await sendHeartbeat("hb_nonce_4_123456", {
      lat: 22.3105,
      lng: 73.1795,
      accuracyMeters: 15,
      mocked: false,
    });
    expect(gujaratRes.status).toBe(200);
    expect(await gujaratRes.json()).toEqual({
      recorded: true,
      heartbeatType: "hometown_visit",
      isVerifiedLocal: true,
      isHometownVisitVerified: true,
    });

    // Neither near SA household nor near Gujarat hometown (e.g. Austin, TX 5 min later? 5 min from India is impossible travel, so advance 24h)
    nowMs += 24 * 3_600 * 1000;
    const austinRes = await sendHeartbeat("hb_nonce_5_123456", {
      lat: 30.2672,
      lng: -97.7431,
      accuracyMeters: 15,
      mocked: false,
    });
    expect(austinRes.status).toBe(200);
    expect(await austinRes.json()).toEqual({
      recorded: false,
      heartbeatType: "none",
      isVerifiedLocal: true,
      isHometownVisitVerified: true,
    });

    // Impossible travel (back to San Antonio 1 minute later? Austin->SA is ~75 mi in 1 min = 4500 mph > 600 mph)
    nowMs += 60 * 1000;
    const teleportRes = await sendHeartbeat("hb_nonce_6_123456", {
      lat: 29.5124,
      lng: -98.5742,
      accuracyMeters: 12,
      mocked: false,
    });
    expect(teleportRes.status).toBe(403);
    expect(((await teleportRes.json()) as { error: string }).error).toBe("impossible_travel");
    expect(await redis.client.get(`pin_lock:${USER_A}`)).toBe("1");

    // Subsequent request during 24h lock -> 403 pin_updates_locked
    const lockedRes = await sendHeartbeat("hb_nonce_7_123456", {
      lat: 29.5124,
      lng: -98.5742,
      accuracyMeters: 12,
      mocked: false,
    });
    expect(lockedRes.status).toBe(403);
    expect(((await lockedRes.json()) as { error: string }).error).toBe("pin_updates_locked");
    expect(recordedHeartbeats).toHaveLength(3);
  });

  it("persists and enforces impossible travel pin_locked_until in Postgres inside gpsGate even after Redis lock eviction", async () => {
    const nowMs = 1_700_000_060_000;
    const redis = createInMemoryRedis(nowMs);
    const { db, users } = createInMemoryDb(authUsers);

    const hh = await db.createHouseholdWithAdmin({
      displayLabel: "Existing",
      lifeStage: "couple",
      exactPoint: { lat: 29.5124, lng: -98.5742 },
      publicPoint: { lat: 29.52, lng: -98.58 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "Medical Center",
      userId: USER_A,
      firstName: "Aarav",
      avatarUrl: null,
      phoneE164: "+12105550101",
      ageBracket: "30s",
      hometownName: "Vesu, Surat, Gujarat",
      hometownDistrict: "Surat",
      hometownPoint: { lat: 21.1418, lng: 72.7709 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: new Date(nowMs - 60_000).toISOString(),
    });
    const existing = users.get(USER_A)!;
    existing.last_gps_lat = 23.0225;
    existing.last_gps_lng = 72.5714;
    existing.last_gps_at = new Date(nowMs - 60_000).toISOString();

    const joinHandler = createJoinHouseholdHandler({
      db,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      nowMs: () => nowMs,
    });

    const sendJoin = async (nonce: string) => {
      await redis.client.setEx(`auth_nonce:${USER_A}:${nonce}`, 60, "1");
      const body = {
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 15 },
        inviteCode: hh.invite_code,
        hometownLocationId: "surat-vesu",
        firstName: "Aarav",
      };
      const payloadHash = await sha256Hex(canonicalizeAttestationPayload(body));
      return joinHandler(
        new Request("https://edge.local/join-household", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: { platform: "android", nonce, token: "tok", payloadHash },
            ...body,
          }),
        }),
      );
    };

    // Teleport from Ahmedabad to San Antonio in 60s -> 403 impossible_travel + DB pin_locked_until persisted
    const teleportRes = await sendJoin("gate_lock_nonce_0001");
    expect(teleportRes.status).toBe(403);
    expect(await teleportRes.json()).toMatchObject({ error: "impossible_travel" });
    expect(await redis.client.get(`pin_lock:${USER_A}`)).toBe("1");
    expect(users.get(USER_A)?.pin_locked_until).toBe(new Date(nowMs + 86_400 * 1000).toISOString());

    // Evict Redis lock -> DB pin_locked_until still enforces 403 pin_updates_locked
    redis.store.delete(`pin_lock:${USER_A}`);
    const evictedRetryRes = await sendJoin("gate_lock_nonce_0002");
    expect(evictedRetryRes.status).toBe(403);
    expect(await evictedRetryRes.json()).toMatchObject({ error: "pin_updates_locked" });
  });

  it("fails closed (503) on gpsGate DB/Redis errors and falls back to last_verified_at + household exact point", async () => {
    const nowMs = 1_700_000_060_000;
    const redis = createInMemoryRedis(nowMs);
    const { db, users } = createInMemoryDb(authUsers);

    const hh = await db.createHouseholdWithAdmin({
      displayLabel: "Fallback Household",
      lifeStage: "couple",
      exactPoint: { lat: 23.0225, lng: 72.5714 }, // Ahmedabad 60s ago -> impossible travel via fallback
      publicPoint: { lat: 29.52, lng: -98.58 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "Medical Center",
      userId: USER_A,
      firstName: "Aarav",
      avatarUrl: null,
      phoneE164: "+12105550101",
      ageBracket: "30s",
      hometownName: "Vesu, Surat, Gujarat",
      hometownDistrict: "Surat",
      hometownPoint: { lat: 21.1418, lng: 72.7709 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: new Date(nowMs - 60_000).toISOString(),
    });
    // Ensure last_gps_* columns are null so fallback path executes
    const userRow = users.get(USER_A)!;
    userRow.last_gps_lat = null;
    userRow.last_gps_lng = null;
    userRow.last_gps_at = null;

    const sendWith = async (
      overrideDb: EdgeDbAdapter,
      overrideRedis: UpstashRedisClient,
      nonce: string,
    ) => {
      await redis.client.setEx(`auth_nonce:${USER_A}:${nonce}`, 60, "1");
      const body = {
        gps: { lat: 29.5124, lng: -98.5742, accuracyMeters: 15 },
        inviteCode: hh.invite_code,
        hometownLocationId: "surat-vesu",
        firstName: "Aarav",
      };
      const payloadHash = await sha256Hex(canonicalizeAttestationPayload(body));
      const handler = createJoinHouseholdHandler({
        db: overrideDb,
        redis: overrideRedis,
        attestation: { redis: redis.client, mode: "dev_bypass" },
        nowMs: () => nowMs,
      });
      return handler(
        new Request("https://edge.local/join-household", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: { platform: "android", nonce, token: "tok", payloadHash },
            ...body,
          }),
        }),
      );
    };

    // 1. getUserProfile throws -> 503 service_unavailable
    const profileErrDb: EdgeDbAdapter = {
      ...db,
      async getUserProfile() {
        throw new Error("db down");
      },
    };
    const profileErrRes = await sendWith(profileErrDb, redis.client, "gate_err_nonce_00001");
    expect(profileErrRes.status).toBe(503);
    expect(await profileErrRes.json()).toMatchObject({ error: "service_unavailable" });

    // 2. setUserPinLock throws on impossible travel via last_verified_at fallback -> 503 service_unavailable
    const lockErrDb: EdgeDbAdapter = {
      ...db,
      async setUserPinLock() {
        throw new Error("db write failed");
      },
    };
    const lockErrRes = await sendWith(lockErrDb, redis.client, "gate_err_nonce_00002");
    expect(lockErrRes.status).toBe(503);
    expect(await lockErrRes.json()).toMatchObject({ error: "service_unavailable" });

    // 3. redisReadFailed on last_gps with no DB GPS history -> 503 service_unavailable
    redis.store.delete(`pin_lock:${USER_A}`);
    userRow.last_verified_at = null;
    userRow.pin_locked_until = null;
    const lastGpsFailRedis: UpstashRedisClient = {
      ...redis.client,
      async get(key) {
        if (key.startsWith("last_gps:")) {
          throw new Error("redis read failed");
        }
        return redis.client.get(key);
      },
    };
    const redisErrRes = await sendWith(db, lastGpsFailRedis, "gate_err_nonce_00003");
    expect(redisErrRes.status).toBe(503);
    expect(await redisErrRes.json()).toMatchObject({ error: "service_unavailable" });

    // 4. last_verified_at + getHouseholdExactPoint fallback triggers impossible_travel (403)
    userRow.last_verified_at = new Date(nowMs - 60_000).toISOString();
    const fallbackTravelRes = await sendWith(db, redis.client, "gate_err_nonce_00004");
    expect(fallbackTravelRes.status).toBe(403);
    expect(await fallbackTravelRes.json()).toMatchObject({ error: "impossible_travel" });
  });

  it("waitlist-signup validates inputs, supports idempotent duplicates, attaches optional userId, and enforces IP rate limit", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb(authUsers);
    const seenContacts = new Map<string, string>();
    const capturedUserIds: Array<string | null> = [];

    const spyDb: EdgeDbAdapter = {
      ...db,
      async createWaitlistSignup(input) {
        capturedUserIds.push(input.userId);
        const key = `${input.contact}::${input.resolvedCity}`;
        const existing = seenContacts.get(key);
        if (existing) {
          return { id: existing, alreadySignedUp: true };
        }
        const id = `wl-${seenContacts.size + 1}`;
        seenContacts.set(key, id);
        return { id, alreadySignedUp: false };
      },
    };

    const handler = createWaitlistSignupHandler({
      db: spyDb,
      redis: redis.client,
      nowMs: () => 1_700_000_000_000,
    });

    // Missing customCity for "Other" -> 400
    const badRes = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.5" },
        body: JSON.stringify({
          metro: "Other",
          contact: "user@example.com",
        }),
      }),
    );
    expect(badRes.status).toBe(400);

    // Anonymous email signup -> 200, normalizes email, identical response shape (no membership disclosure)
    const createRes = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.5" },
        body: JSON.stringify({
          metro: "Austin, TX",
          contact: "  User@Example.COM ",
          source: "web",
        }),
      }),
    );
    expect(createRes.status).toBe(200);
    const createBody = (await createRes.json()) as {
      ok: boolean;
      resolvedCity: string;
    };
    expect(createBody).toEqual({
      ok: true,
      resolvedCity: "Austin, TX",
    });
    expect(capturedUserIds[0]).toBeNull();

    // Duplicate signup with authenticated user -> identical 200 response
    const dupRes = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-a",
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.5",
        },
        body: JSON.stringify({
          metro: "Austin, TX",
          contact: "user@example.com",
        }),
      }),
    );
    expect(dupRes.status).toBe(200);
    expect(await dupRes.json()).toEqual({
      ok: true,
      resolvedCity: "Austin, TX",
    });
    expect(capturedUserIds[1]).toBe(USER_A);

    // Exhaust 5/hr rate limit (3 requests already made above + 2 more = 5)
    for (let i = 0; i < 2; i++) {
      const r = await handler(
        new Request("https://edge.local/waitlist-signup", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.5" },
          body: JSON.stringify({
            metro: "Houston, TX",
            contact: `+1 (210) 555-010${i}`,
          }),
        }),
      );
      expect(r.status).toBe(200);
    }

    const limitedRes = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.5" },
        body: JSON.stringify({
          metro: "Dallas-Fort Worth, TX",
          contact: "+12105550199",
        }),
      }),
    );
    expect(limitedRes.status).toBe(429);
  });

  it("waitlist-signup honors trusted proxy visitor IP headers and ignores spoofed headers", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb(authUsers);
    const capturedSources: string[] = [];

    const spyDb: EdgeDbAdapter = {
      ...db,
      async createWaitlistSignup(input) {
        capturedSources.push(input.source);
        return { id: `wl-${capturedSources.length}`, alreadySignedUp: false };
      },
    };

    const handler = createWaitlistSignupHandler({
      db: spyDb,
      redis: redis.client,
      trustedProxySecret: "proxy-secret-xyz",
      nowMs: () => 1_700_000_000_000,
    });

    // Exhaust 5/hr limit for visitor IP A via trusted proxy headers
    for (let i = 0; i < 5; i++) {
      const res = await handler(
        new Request("https://edge.local/waitlist-signup", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "10.0.0.1",
            "x-secondhome-proxy-secret": "proxy-secret-xyz",
            "x-secondhome-client-ip": "203.0.113.10",
          },
          body: JSON.stringify({
            metro: "Austin, TX",
            contact: `visitor-a-${i}@example.com`,
            source: "web",
          }),
        }),
      );
      expect(res.status).toBe(200);
    }

    const blockedA = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "10.0.0.1",
          "x-secondhome-proxy-secret": "proxy-secret-xyz",
          "x-secondhome-client-ip": "203.0.113.10",
        },
        body: JSON.stringify({
          metro: "Austin, TX",
          contact: "visitor-a-6@example.com",
          source: "web",
        }),
      }),
    );
    expect(blockedA.status).toBe(429);

    // Distinct visitor IP B through the same proxy IP is still allowed
    const allowedB = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "10.0.0.1",
          "x-secondhome-proxy-secret": "proxy-secret-xyz",
          "x-secondhome-client-ip": "203.0.113.11",
        },
        body: JSON.stringify({
          metro: "Houston, TX",
          contact: "visitor-b@example.com",
          source: "web",
        }),
      }),
    );
    expect(allowedB.status).toBe(200);
    expect(await allowedB.json()).toEqual({ ok: true, resolvedCity: "Houston, TX" });
    expect(capturedSources).toEqual(["web", "web", "web", "web", "web", "web"]);

    // Spoofed x-secondhome-client-ip without valid secret falls back to x-forwarded-for (10.0.0.1)
    for (let i = 0; i < 5; i++) {
      const spoofed = await handler(
        new Request("https://edge.local/waitlist-signup", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "10.0.0.1",
            "x-secondhome-proxy-secret": "wrong-secret",
            "x-secondhome-client-ip": `198.51.100.${i + 20}`,
          },
          body: JSON.stringify({
            metro: "Austin, TX",
            contact: `spoof-${i}@example.com`,
            source: "web",
          }),
        }),
      );
      expect(spoofed.status).toBe(200);
    }

    const spoofedBlocked = await handler(
      new Request("https://edge.local/waitlist-signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "10.0.0.1",
          "x-secondhome-client-ip": "198.51.100.99",
        },
        body: JSON.stringify({
          metro: "Austin, TX",
          contact: "spoof-blocked@example.com",
          source: "web",
        }),
      }),
    );
    expect(spoofedBlocked.status).toBe(429);
  });
});

describe("delete-account handler", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => null,
      deleteAuthUser: async () => {},
    });

    const missingAuth = await handler(
      new Request("https://edge.local/delete-account", { method: "POST" }),
    );
    expect(missingAuth.status).toBe(401);

    const invalidAuth = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer bad-jwt" },
      }),
    );
    expect(invalidAuth.status).toBe(401);
  });

  it("rejects malformed or invalid supplied JSON bodies with 400", async () => {
    const deletedUsers: string[] = [];
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      deleteAuthUser: async (id) => {
        deletedUsers.push(id);
      },
    });

    const malformed = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: "{not-json",
      }),
    );
    expect(malformed.status).toBe(400);

    const invalidField = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ appleRefreshToken: 123 }),
      }),
    );
    expect(invalidField.status).toBe(400);
    expect(deletedUsers).toEqual([]);
  });

  it("deletes authenticated user and invokes Apple revocation when provider is apple", async () => {
    const deletedUsers: string[] = [];
    const revokedTokens: Array<{
      userId: string;
      appleRefreshToken?: string;
      appleAuthorizationCode?: string;
    }> = [];

    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: true }),
      revokeAppleAuthorization: async (params) => {
        revokedTokens.push(params);
        return "revoked";
      },
      deleteAuthUser: async (id) => {
        deletedUsers.push(id);
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ appleRefreshToken: "apple-refresh-123" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "revoked" });
    expect(revokedTokens).toEqual([
      {
        userId: "user-1",
        appleRefreshToken: "apple-refresh-123",
        appleAuthorizationCode: undefined,
      },
    ]);
    expect(deletedUsers).toEqual(["user-1"]);
  });

  it("proceeds with deletion and returns manual_required if Apple revocation fails", async () => {
    const deletedUsers: string[] = [];
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: true }),
      revokeAppleAuthorization: async () => {
        throw new Error("apple 503");
      },
      deleteAuthUser: async (id) => {
        deletedUsers.push(id);
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "manual_required" });
    expect(deletedUsers).toEqual(["user-1"]);
  });

  it("treats an empty ReadableStream body without Content-Length: 0 as no payload", async () => {
    const deletedUsers: string[] = [];
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      deleteAuthUser: async (id) => {
        deletedUsers.push(id);
      },
    });

    const emptyStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: emptyStream,
        duplex: "half",
      } as RequestInit),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "not_applicable" });
    expect(deletedUsers).toEqual(["user-1"]);
  });

  it("retries deleteAuthUser on Postgres deadlock (40P01) and succeeds", async () => {
    let attempts = 0;
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      deleteAuthUser: async () => {
        attempts += 1;
        if (attempts < 2) {
          const err = Object.assign(new Error("deadlock detected"), { code: "40P01" });
          throw err;
        }
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(200);
    expect(attempts).toBe(2);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "not_applicable" });
  });

  it("returns 500 if deleteAuthUser fails", async () => {
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      deleteAuthUser: async () => {
        throw new Error("db error");
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(500);
  });

  it("cleans up user avatar storage before deleting the auth user", async () => {
    const callOrder: string[] = [];
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      cleanupUserStorage: async (id) => {
        callOrder.push(`cleanup:${id}`);
      },
      deleteAuthUser: async (id) => {
        callOrder.push(`delete:${id}`);
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "not_applicable" });
    expect(callOrder).toEqual(["cleanup:user-1", "delete:user-1"]);
  });

  it("proceeds with account deletion when avatar storage cleanup throws", async () => {
    const deletedUsers: string[] = [];
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      cleanupUserStorage: async () => {
        throw new Error("storage 503");
      },
      deleteAuthUser: async (id) => {
        deletedUsers.push(id);
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "not_applicable" });
    expect(deletedUsers).toEqual(["user-1"]);
  });

  it("proceeds with account deletion when avatar storage cleanup stalls", async () => {
    const deletedUsers: string[] = [];
    const handler = createDeleteAccountHandler({
      getAuthUser: async () => ({ id: "user-1", isAppleProvider: false }),
      storageCleanupTimeoutMs: 25,
      cleanupUserStorage: () => new Promise(() => {}),
      deleteAuthUser: async (id) => {
        deletedUsers.push(id);
      },
    });

    const res = await handler(
      new Request("https://edge.local/delete-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, appleRevocation: "not_applicable" });
    expect(deletedUsers).toEqual(["user-1"]);
  });
});

describe("notify-connection-event handler", () => {
  const USER_A = "11111111-1111-4111-8111-111111111111";
  const USER_B = "22222222-2222-4222-8222-222222222222";

  it("notifies the original requester when the recipient accepts", async () => {
    const sent: Array<{ recipientUserId: string; title: string; data: Record<string, unknown> }> =
      [];

    const handler = createNotifyConnectionEventHandler({
      getAuthUser: async () => ({ id: USER_B }),
      getAcceptedConnectionForRecipient: async ({ connectionId, recipientUserId }) => {
        expect(recipientUserId).toBe(USER_B);
        return {
          requesterId: USER_A,
          recipientFirstName: "Meera",
          recipientHouseholdId: "10000000-0000-4000-8000-000000000002",
        };
      },
      sendPushToUser: async (msg) => {
        sent.push(msg);
      },
    });

    const res = await handler(
      new Request("https://edge.local/notify-connection-event", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          connectionId: "30000000-0000-4000-8000-000000000001",
          event: "accepted",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.recipientUserId).toBe(USER_A);
    expect(sent[0]?.title).toContain("Meera");
    expect(sent[0]?.data.type).toBe("connection_accepted");
  });

  it("tailors accepted push notification copy for known_friend connections", async () => {
    const sent: Array<{ title: string; body: string }> = [];
    const handler = createNotifyConnectionEventHandler({
      getAuthUser: async () => ({ id: USER_B }),
      getAcceptedConnectionForRecipient: async () => ({
        requesterId: USER_A,
        recipientFirstName: "Meera",
        recipientHouseholdId: "10000000-0000-4000-8000-000000000002",
        relationshipType: "known_friend",
      }),
      sendPushToUser: async ({ title, body }) => {
        sent.push({ title, body });
      },
    });

    const res = await handler(
      new Request("https://edge.local/notify-connection-event", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          connectionId: "30000000-0000-4000-8000-000000000001",
          event: "accepted",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(sent).toEqual([
      {
        title: "Meera confirmed your connection!",
        body: "You're now connected in your Second Home circle.",
      },
    ]);
  });

  it("returns 404 if accepted connection is not found for caller", async () => {
    const handler = createNotifyConnectionEventHandler({
      getAuthUser: async () => ({ id: USER_B }),
      getAcceptedConnectionForRecipient: async () => null,
      sendPushToUser: async () => {},
    });

    const res = await handler(
      new Request("https://edge.local/notify-connection-event", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          connectionId: "30000000-0000-4000-8000-000000000001",
          event: "accepted",
        }),
      }),
    );

    expect(res.status).toBe(404);
  });

  it("deduplicates concurrent/repeated accepted pushes and releases claim on send failure", async () => {
    const claimed = new Set<string>();
    let failFirstSend = true;
    let sendCount = 0;

    const handler = createNotifyConnectionEventHandler({
      getAuthUser: async () => ({ id: USER_B }),
      getAcceptedConnectionForRecipient: async () => ({
        requesterId: USER_A,
        recipientFirstName: "Meera",
        recipientHouseholdId: "10000000-0000-4000-8000-000000000002",
      }),
      claimNotificationDispatch: async ({ connectionId, event }) => {
        const key = `${connectionId}:${event}`;
        if (claimed.has(key)) {
          return false;
        }
        claimed.add(key);
        return true;
      },
      releaseNotificationDispatch: async ({ connectionId, event }) => {
        claimed.delete(`${connectionId}:${event}`);
      },
      sendPushToUser: async () => {
        sendCount += 1;
        if (failFirstSend) {
          failFirstSend = false;
          return false;
        }
        return true;
      },
    });

    const makeReq = () =>
      new Request("https://edge.local/notify-connection-event", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          connectionId: "30000000-0000-4000-8000-000000000001",
          event: "accepted",
        }),
      });

    // First call fails to push -> releases claim and returns 503 so a retry can succeed.
    const r1 = await handler(makeReq());
    expect(r1.status).toBe(503);
    expect(sendCount).toBe(1);
    expect(claimed.size).toBe(0);

    // Retry succeeds and retains claim.
    const r2 = await handler(makeReq());
    expect(r2.status).toBe(200);
    expect(sendCount).toBe(2);
    expect(claimed.size).toBe(1);

    // Duplicate call is deduplicated without calling sendPushToUser again.
    const r3 = await handler(makeReq());
    expect(r3.status).toBe(200);
    expect(await r3.json()).toEqual({ ok: true, deduplicated: true });
    expect(sendCount).toBe(2);
  });

  it("returns 503 without sending if claimNotificationDispatch throws", async () => {
    let sentCount = 0;
    const handler = createNotifyConnectionEventHandler({
      getAuthUser: async () => ({ id: USER_B }),
      getAcceptedConnectionForRecipient: async () => ({
        requesterId: USER_A,
        recipientFirstName: "Meera",
        recipientHouseholdId: "10000000-0000-4000-8000-000000000002",
      }),
      claimNotificationDispatch: async () => {
        throw new Error("redis unavailable");
      },
      sendPushToUser: async () => {
        sentCount += 1;
        return true;
      },
    });

    const res = await handler(
      new Request("https://edge.local/notify-connection-event", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          connectionId: "30000000-0000-4000-8000-000000000001",
          event: "accepted",
        }),
      }),
    );

    expect(res.status).toBe(503);
    expect(sentCount).toBe(0);
  });

  it("treats Expo error tickets as failed even on HTTP 200", async () => {
    const result = await sendExpoPushMessages(
      [{ to: "ExponentPushToken[abc]", title: "Hi", body: "Test" }],
      undefined,
      async () =>
        new Response(
          JSON.stringify({
            data: [{ status: "error", details: { error: "DeviceNotRegistered" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(result.ok).toBe(false);
    expect(result.acceptedTicketIds).toEqual([]);
    expect(result.invalidTokens).toEqual(["ExponentPushToken[abc]"]);
  });

  it("dispatch-match-alerts requires service-role bearer token and schedules continuation", async () => {
    const scheduledHouseholds: string[] = [];
    const handler = createDispatchMatchAlertsHandler({
      expectedServiceRoleKey: "service-role-secret",
      dispatch: async (householdId) => {
        scheduledHouseholds.push(householdId);
      },
      scheduleBackgroundTask: (task) => {
        void task;
      },
    });

    const unauth = await handler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: { Authorization: "Bearer wrong", "Content-Type": "application/json" },
        body: JSON.stringify({ householdId: "10000000-0000-4000-8000-000000000002" }),
      }),
    );
    expect(unauth.status).toBe(401);

    const ok = await handler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: {
          Authorization: "Bearer service-role-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ householdId: "10000000-0000-4000-8000-000000000002" }),
      }),
    );
    expect(ok.status).toBe(202);
    expect(scheduledHouseholds).toEqual(["10000000-0000-4000-8000-000000000002"]);

    // Also accepts sb_secret_... via apikey header when expectedSecretKeys is configured
    const secretHandler = createDispatchMatchAlertsHandler({
      expectedSecretKeys: ["sb_secret_default_key"],
      dispatch: async (householdId) => {
        scheduledHouseholds.push(householdId);
      },
      sweep: async () => ({ sweptHouseholds: 0 }),
    });
    const wrongApiKey = await secretHandler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: { apikey: "sb_secret_wrong", "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "sweep" }),
      }),
    );
    expect(wrongApiKey.status).toBe(401);

    const validApiKey = await secretHandler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: { apikey: "sb_secret_default_key", "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "sweep" }),
      }),
    );
    expect(validApiKey.status).toBe(202);
  });

  it("dispatch-match-alerts supports sweep mode, resetCursor, and rejects invalid payloads", async () => {
    const dispatched: Array<{ householdId: string; resetCursor?: boolean }> = [];
    const sweptLimits: Array<number | undefined> = [];
    const scheduledTasks: Promise<unknown>[] = [];

    const handler = createDispatchMatchAlertsHandler({
      expectedServiceRoleKey: "service-role-secret",
      dispatch: async (householdId, options) => {
        dispatched.push({ householdId, resetCursor: options?.resetCursor });
      },
      sweep: async (limit) => {
        sweptLimits.push(limit);
        return { sweptHouseholds: 2 };
      },
      scheduleBackgroundTask: (task) => {
        scheduledTasks.push(task);
      },
    });

    const invalid = await handler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: {
          Authorization: "Bearer service-role-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ householdId: "not-a-uuid" }),
      }),
    );
    expect(invalid.status).toBe(400);

    const sweepExplicit = await handler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: {
          Authorization: "Bearer service-role-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mode: "sweep", limit: 15 }),
      }),
    );
    expect(sweepExplicit.status).toBe(202);
    expect(await sweepExplicit.json()).toEqual({ ok: true, scheduled: true, mode: "sweep" });

    const sweepEmpty = await handler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: {
          Authorization: "Bearer service-role-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(sweepEmpty.status).toBe(202);

    const resetDispatch = await handler(
      new Request("https://edge.local/dispatch-match-alerts", {
        method: "POST",
        headers: {
          Authorization: "Bearer service-role-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          householdId: "10000000-0000-4000-8000-000000000002",
          resetCursor: true,
        }),
      }),
    );
    expect(resetDispatch.status).toBe(202);

    await Promise.all(scheduledTasks);
    expect(sweptLimits).toEqual([15, undefined]);
    expect(dispatched).toEqual([
      { householdId: "10000000-0000-4000-8000-000000000002", resetCursor: true },
    ]);
  });

  it("join-household triggers onHouseholdJoined only when accountStatus is active", async () => {
    const USER_A = "11111111-1111-4111-8111-111111111111";
    const USER_B = "22222222-2222-4222-8222-222222222222";
    const USER_C = "33333333-3333-4333-8333-333333333333";

    const authUsers: Record<string, AuthUser> = {
      "jwt-b": { id: USER_B, phone: "+12105550102" },
      "jwt-c": { id: USER_C, phone: "+12105550103" },
    };
    const { db } = createInMemoryDb(authUsers);
    const redis = createInMemoryRedis(1_700_000_000_000);

    const hh = await db.createHouseholdWithAdmin({
      displayLabel: "Patel Family",
      lifeStage: "couple",
      exactPoint: { lat: 29.703, lng: -98.1245 },
      publicPoint: { lat: 29.713, lng: -98.1345 },
      h3IndexRes7: "874896600ffffff",
      neighborhoodName: "New Braunfels",
      userId: USER_A,
      firstName: "Aarav",
      avatarUrl: null,
      phoneE164: "+12105550101",
      ageBracket: "30s",
      hometownName: "Alkapuri, Vadodara, Gujarat",
      hometownDistrict: "Vadodara",
      hometownPoint: { lat: 22.3119, lng: 73.1723 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-11-28T10:00:00.000Z",
    });

    const triggeredHouseholds: string[] = [];
    const scheduledTasks: Promise<unknown>[] = [];
    const attestationDeps: AttestationDeps = {
      redis: redis.client,
      mode: "dev_bypass",
    };

    const joinHandler = createJoinHouseholdHandler({
      db,
      redis: redis.client,
      attestation: attestationDeps,
      nowMs: () => 1_700_000_060_000,
      onHouseholdJoined: async (householdId) => {
        triggeredHouseholds.push(householdId);
      },
      scheduleBackgroundTask: (task) => {
        scheduledTasks.push(task);
      },
    });

    const sendJoin = async (jwt: string, userId: string, body: Record<string, unknown>) => {
      const nonce = `nonce_${Math.random().toString(16).slice(2)}`.padEnd(20, "0");
      await redis.client.setEx(`auth_nonce:${userId}:${nonce}`, 60, "1");
      const payloadHash = await sha256Hex(canonicalizeAttestationPayload(body));
      return joinHandler(
        new Request("https://edge.local/join-household", {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            attestation: { platform: "android", nonce, token: "tok", payloadHash },
            ...body,
          }),
        }),
      );
    };

    // High-precision GPS -> active -> triggers onHouseholdJoined
    const activeRes = await sendJoin("jwt-b", USER_B, {
      gps: { lat: 29.7031, lng: -98.1246, accuracyMeters: 15 },
      inviteCode: hh.invite_code,
      hometownLocationId: "surat-vesu",
      firstName: "Diya",
    });
    expect(activeRes.status).toBe(201);
    expect((await activeRes.json()).status).toBe("active");

    // Low-precision GPS (<4 decimals) -> quarantined with null last_verified_at -> does NOT trigger onHouseholdJoined
    const quarantinedRes = await sendJoin("jwt-c", USER_C, {
      gps: { lat: 29.7, lng: -98.12, accuracyMeters: 15 },
      inviteCode: hh.invite_code,
      hometownLocationId: "surat-vesu",
      firstName: "Kiran",
    });
    expect(quarantinedRes.status).toBe(201);
    expect((await quarantinedRes.json()).status).toBe("quarantined");
    expect((await db.getUserProfile(USER_C))?.last_verified_at).toBeNull();

    await Promise.all(scheduledTasks);
    expect(triggeredHouseholds).toEqual([hh.id]);
  });

  it("activate-account triggers onAccountActivated only when transitioning quarantined -> active", async () => {
    const activatedHouseholds: string[] = [];
    const scheduledTasks: Promise<unknown>[] = [];
    let existingStatus = "quarantined";
    let existingLastVerifiedAt: string | null = null;

    const handler = createActivateAccountHandler({
      getAuthUser: async () => ({
        id: "11111111-1111-4111-8111-111111111111",
        phone: "12105550199",
        phoneConfirmedAt: "2026-12-15T20:00:00.000Z",
      }),
      getExistingUser: async () => ({
        id: "11111111-1111-4111-8111-111111111111",
        status: existingStatus,
        lastVerifiedAt: existingLastVerifiedAt,
      }),
      activateQuarantinedUser: async () => ({
        status: "active",
        householdId: "10000000-0000-4000-8000-000000000002",
      }),
      onAccountActivated: async (householdId) => {
        activatedHouseholds.push(householdId);
      },
      scheduleBackgroundTask: (task) => {
        scheduledTasks.push(task);
      },
    });

    const req = () =>
      new Request("https://edge.local/activate-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      });

    // Newly onboarded quarantined user -> activates & triggers match alerts
    const res1 = await handler(req());
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ status: "active", phoneVerified: true });

    // Already active -> returns active without re-triggering
    existingStatus = "active";
    existingLastVerifiedAt = "2026-12-15T20:00:00.000Z";
    const res2 = await handler(req());
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ status: "active", phoneVerified: true });

    // Moderation-quarantined user (lastVerifiedAt !== null) -> 403
    existingStatus = "quarantined";
    existingLastVerifiedAt = "2026-12-10T20:00:00.000Z";
    const res3 = await handler(req());
    expect(res3.status).toBe(403);

    await Promise.all(scheduledTasks);
    expect(activatedHouseholds).toEqual(["10000000-0000-4000-8000-000000000002"]);
  });

  it("activate-account handles concurrent activation race idempotently", async () => {
    let lookups = 0;
    const activatedHouseholds: string[] = [];
    const handler = createActivateAccountHandler({
      getAuthUser: async () => ({
        id: "11111111-1111-4111-8111-111111111111",
        phone: "+12105550199",
        phoneConfirmedAt: "2026-12-15T20:00:00.000Z",
      }),
      getExistingUser: async () => {
        lookups += 1;
        return {
          id: "11111111-1111-4111-8111-111111111111",
          status: lookups === 1 ? "quarantined" : "active",
          lastVerifiedAt: lookups === 1 ? null : "2026-12-15T20:00:00.000Z",
        };
      },
      activateQuarantinedUser: async () => null,
      onAccountActivated: async (householdId) => {
        activatedHouseholds.push(householdId);
      },
    });

    const res = await handler(
      new Request("https://edge.local/activate-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "active", phoneVerified: true });
    expect(activatedHouseholds).toEqual([]);

    // Recheck sees suspended -> returns 403
    let suspLookups = 0;
    const suspHandler = createActivateAccountHandler({
      getAuthUser: async () => ({
        id: "11111111-1111-4111-8111-111111111111",
        phone: "+12105550199",
        phoneConfirmedAt: "2026-12-15T20:00:00.000Z",
      }),
      getExistingUser: async () => {
        suspLookups += 1;
        return {
          id: "11111111-1111-4111-8111-111111111111",
          status: suspLookups === 1 ? "quarantined" : "suspended",
          lastVerifiedAt: null,
        };
      },
      activateQuarantinedUser: async () => null,
    });
    const suspRes = await suspHandler(
      new Request("https://edge.local/activate-account", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
    );
    expect(suspRes.status).toBe(403);
  });

  it("dispatchNewHouseholdMatchAlerts requests rescan when lock is busy and skips exhausted retry channels", async () => {
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const upserts: Array<{ channel: string; status: string }> = [];
    let pushCalls = 0;
    let waCalls = 0;

    // 1. Busy lock with resetCursor: true -> calls request_match_alert_rescan (using Postgrest-like thenable without .catch)
    const busyAdminClient = {
      rpc: (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        const result =
          fn === "claim_match_alert_dispatch"
            ? { data: false, error: null }
            : { data: null, error: null };
        return {
          then<TResult1 = typeof result, TResult2 = never>(
            onfulfilled?: ((value: typeof result) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) {
            return Promise.resolve(result).then(onfulfilled, onrejected);
          },
        };
      },
    };
    await dispatchNewHouseholdMatchAlerts("hh-busy", {
      resetCursor: true,
      adminClient: busyAdminClient,
    });
    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "claim_match_alert_dispatch",
      "request_match_alert_rescan",
    ]);

    // 2. Per-channel retry cap: push exhausted (attempt_count=5), whatsapp eligible (attempt_count=1)
    const retryAdminClient = {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === "claim_match_alert_dispatch") {
          return { data: true, error: null };
        }
        if (fn === "find_whatsapp_match_alert_recipients") {
          if (args.p_retry_failed === true) {
            return {
              data: [
                {
                  user_id: "user-1",
                  first_name: "Asha",
                  phone_e164: "+12105550111",
                  whatsapp_alerts_opt_in: true,
                  hometown_district: "Vadodara",
                  neighborhood_name: "Stone Oak",
                },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        }
        return { data: null, error: null };
      },
      from: (table: string) => {
        if (table === "match_alert_dispatch_state") {
          const chain = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: async () => ({
              data: {
                last_cursor_user_id: null,
                primary_completed_at: "2026-12-15T20:00:00.000Z",
                rescan_requested: false,
              },
              error: null,
            }),
            upsert: async () => ({ error: null }),
          };
          return chain;
        }
        if (table === "device_push_tokens") {
          const chain = {
            select: () => chain,
            in: async () => ({
              data: [
                {
                  user_id: "user-1",
                  expo_push_token: "ExponentPushToken[u1]",
                  updated_at: "2026-12-15T20:00:00.000Z",
                },
              ],
              error: null,
            }),
          };
          return chain;
        }
        if (table === "match_alert_deliveries") {
          const chain = {
            select: () => chain,
            eq: () => chain,
            in: async () => ({
              data: [
                {
                  recipient_user_id: "user-1",
                  channel: "push",
                  status: "failed",
                  attempt_count: 5,
                  created_at: "2026-12-15T19:00:00.000Z",
                },
                {
                  recipient_user_id: "user-1",
                  channel: "whatsapp",
                  status: "failed",
                  attempt_count: 1,
                  created_at: "2026-12-15T19:00:00.000Z",
                },
              ],
              error: null,
            }),
            upsert: async (row: { channel: string; status: string }) => {
              upserts.push({ channel: row.channel, status: row.status });
              return { error: null };
            },
          };
          return chain;
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    await dispatchNewHouseholdMatchAlerts("hh-retry", {
      adminClient: retryAdminClient,
      nowMs: () => Date.parse("2026-12-15T20:00:00.000Z"),
      expoToken: "expo-tok",
      waAccessToken: "wa-tok",
      waPhoneNumberId: "wa-phone-id",
      sendPush: async () => {
        pushCalls += 1;
        return { ok: true, acceptedTicketIds: ["t1"], invalidTokens: [] };
      },
      sendWhatsapp: async () => {
        waCalls += 1;
        return true;
      },
    });

    expect(pushCalls).toBe(0);
    expect(waCalls).toBe(1);
    expect(upserts).toEqual([{ channel: "whatsapp", status: "sent" }]);
  });

  it("dispatchNewHouseholdMatchAlerts restarts primary scan when rescan_requested is true", async () => {
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const primaryAfterIds: Array<string | null> = [];

    const rescanClient = {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        if (fn === "claim_match_alert_dispatch") {
          return { data: true, error: null };
        }
        if (fn === "find_whatsapp_match_alert_recipients") {
          if (args.p_retry_failed === false) {
            primaryAfterIds.push((args.p_after_user_id as string | null) ?? null);
          }
          return { data: [], error: null };
        }
        return { data: null, error: null };
      },
      from: (table: string) => {
        if (table === "match_alert_dispatch_state") {
          const chain = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: async () => ({
              data: {
                last_cursor_user_id: "user-99",
                primary_completed_at: "2026-12-15T20:00:00.000Z",
                rescan_requested: true,
              },
              error: null,
            }),
            upsert: async () => ({ error: null }),
          };
          return chain;
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    await dispatchNewHouseholdMatchAlerts("hh-rescan", {
      adminClient: rescanClient,
    });

    expect(rpcCalls.map((c) => c.fn)).toContain("reset_match_alert_dispatch_cursor");
    expect(primaryAfterIds).toEqual([null]);
  });

  it("sweepPendingMatchAlerts shares deadlineAtMs across households and stops when budget expires", async () => {
    let clockMs = 1_700_000_000_000;
    const dispatched: Array<{ householdId: string; deadlineAtMs?: number }> = [];

    const result = await sweepPendingMatchAlerts(10, {
      nowMs: () => clockMs,
      adminClient: {
        rpc: async (fn: string) => {
          expect(fn).toBe("find_pending_match_alert_households");
          return {
            data: [{ household_id: "hh-1" }, { household_id: "hh-2" }, { household_id: "hh-3" }],
            error: null,
          };
        },
      },
      dispatchHousehold: async (householdId, opts) => {
        dispatched.push({ householdId, deadlineAtMs: opts.deadlineAtMs });
        // Simulate hh-1 taking 10s and hh-2 taking 16s (exceeding 25s shared budget)
        clockMs += householdId === "hh-1" ? 10_000 : 16_000;
      },
    });

    expect(result).toEqual({ sweptHouseholds: 2 });
    expect(dispatched).toEqual([
      { householdId: "hh-1", deadlineAtMs: 1_700_000_025_000 },
      { householdId: "hh-2", deadlineAtMs: 1_700_000_025_000 },
    ]);
  });
});

describe("F-16 community pins edge handlers", () => {
  const USER_A = "10000000-0000-4000-8000-000000000001";
  const authUsers: Record<string, AuthUser> = {
    "jwt-a": { id: USER_A, phone: "+12105550101" },
  };

  it("create-community-pin enforces auth, attestation, active status, SA geofence, duplicate check, and 5/24h rate limit", async () => {
    const redis = createInMemoryRedis();
    const { db, users } = createInMemoryDb(authUsers);
    users.set(USER_A, {
      id: USER_A,
      household_id: "00000000-0000-4000-8000-000000000001",
      status: "quarantined",
      last_verified_at: null,
    });

    const handler = createCreateCommunityPinHandler({
      db,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
    });

    // 1. Unauthenticated -> 401
    const unauth = await handler(
      new Request("https://edge.local/create-community-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(unauth.status).toBe(401);

    // 2. Quarantined account -> 403 account_not_active
    const payload = {
      name: "Wurzbach Indian Grocery",
      category: "grocery",
      notes: "Fresh methi, valor, and weekend khaman-dhokla trays.",
      lat: 29.5142,
      lng: -98.5731,
    };
    const nonce1 = "pin_nonce_1234567890";
    await redis.client.setEx(`auth_nonce:${USER_A}:${nonce1}`, 60, "1");
    const hash1 = await sha256Hex(canonicalizeAttestationPayload(payload));
    const quarantinedRes = await handler(
      new Request("https://edge.local/create-community-pin", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          attestation: {
            platform: "ios",
            nonce: nonce1,
            token: `client-attested:${nonce1}`,
            payloadHash: hash1,
          },
        }),
      }),
    );
    expect(quarantinedRes.status).toBe(403);

    // Activate user
    users.set(USER_A, {
      id: USER_A,
      household_id: "00000000-0000-4000-8000-000000000001",
      status: "active",
      last_verified_at: "2026-12-15T10:00:00.000Z",
    });

    // 3. Outside San Antonio -> 422
    const outsidePayload = {
      name: "Houston Spice Mart",
      category: "grocery",
      notes: "Fresh spices and Gujarati snacks in Houston.",
      lat: 29.7604,
      lng: -95.3698,
    };
    const nonce2 = "pin_nonce_2234567890";
    await redis.client.setEx(`auth_nonce:${USER_A}:${nonce2}`, 60, "1");
    const hash2 = await sha256Hex(canonicalizeAttestationPayload(outsidePayload));
    const outsideRes = await handler(
      new Request("https://edge.local/create-community-pin", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          ...outsidePayload,
          attestation: {
            platform: "ios",
            nonce: nonce2,
            token: `client-attested:${nonce2}`,
            payloadHash: hash2,
          },
        }),
      }),
    );
    expect(outsideRes.status).toBe(422);

    // 4. Happy path -> 201 and 5/24h rate limit -> 429 on 6th
    for (let i = 0; i < 6; i++) {
      const nonce = `pin_nonce_happy_${i}_123456`;
      await redis.client.setEx(`auth_nonce:${USER_A}:${nonce}`, 60, "1");
      const res = await handler(
        new Request("https://edge.local/create-community-pin", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            attestation: {
              platform: "ios",
              nonce,
              token: `client-attested:${nonce}`,
              payloadHash: hash1,
            },
          }),
        }),
      );
      if (i < 5) {
        expect(res.status).toBe(201);
      } else {
        expect(res.status).toBe(429);
      }
    }

    // 5. Duplicate spot -> 409
    const dupRedis = createInMemoryRedis();
    const dupHandler = createCreateCommunityPinHandler({
      db: {
        ...db,
        async createCommunityPin() {
          throw new Error("duplicate_community_pin");
        },
      },
      redis: dupRedis.client,
      attestation: { redis: dupRedis.client, mode: "dev_bypass" },
    });
    const dupNonce = "pin_nonce_dup_12345678";
    await dupRedis.client.setEx(`auth_nonce:${USER_A}:${dupNonce}`, 60, "1");
    const dupRes = await dupHandler(
      new Request("https://edge.local/create-community-pin", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          attestation: {
            platform: "ios",
            nonce: dupNonce,
            token: `client-attested:${dupNonce}`,
            payloadHash: hash1,
          },
        }),
      }),
    );
    expect(dupRes.status).toBe(409);

    // 6. Residential address check -> 422
    const resRedis = createInMemoryRedis();
    const resHandler = createCreateCommunityPinHandler({
      db: {
        ...db,
        async createCommunityPin() {
          throw new Error("residential_address_not_allowed");
        },
      },
      redis: resRedis.client,
      attestation: { redis: resRedis.client, mode: "dev_bypass" },
    });
    const resNonce = "pin_nonce_res_12345678";
    await resRedis.client.setEx(`auth_nonce:${USER_A}:${resNonce}`, 60, "1");
    const resBlock = await resHandler(
      new Request("https://edge.local/create-community-pin", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-a", "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          attestation: {
            platform: "ios",
            nonce: resNonce,
            token: `client-attested:${resNonce}`,
            payloadHash: hash1,
          },
        }),
      }),
    );
    expect(resBlock.status).toBe(422);
  });

  it("web-community-pins filters by category, rejects invalid category, and enforces 10/min IP rate limit", async () => {
    const fixedNow = 1_700_000_000_000;
    const redis = createInMemoryRedis(fixedNow);
    const { db } = createInMemoryDb(authUsers);
    const handler = createWebCommunityPinsHandler({
      db,
      redis: redis.client,
      trustedProxySecret: "proxy-secret",
      nowMs: () => fixedNow,
    });

    const badRes = await handler(
      new Request("https://edge.local/web-community-pins?category=invalid_cat", {
        headers: {
          "x-secondhome-proxy-secret": "proxy-secret",
          "x-secondhome-client-ip": "1.2.3.4",
        },
      }),
    );
    expect(badRes.status).toBe(400);

    const catRes = await handler(
      new Request("https://edge.local/web-community-pins?category=temple", {
        headers: {
          "x-secondhome-proxy-secret": "proxy-secret",
          "x-secondhome-client-ip": "1.2.3.4",
        },
      }),
    );
    expect(catRes.status).toBe(200);
    const catBody = (await catRes.json()) as { pins: Array<{ category: string }>; count: number };
    expect(catBody.count).toBe(1);
    expect(catBody.pins[0]?.category).toBe("temple");

    // Exhaust remaining 8 of 10 requests, then 11th returns 429
    for (let i = 0; i < 8; i++) {
      const r = await handler(
        new Request("https://edge.local/web-community-pins", {
          headers: {
            "x-secondhome-proxy-secret": "proxy-secret",
            "x-secondhome-client-ip": "1.2.3.4",
          },
        }),
      );
      expect(r.status).toBe(200);
    }

    const throttled = await handler(
      new Request("https://edge.local/web-community-pins", {
        headers: {
          "x-secondhome-proxy-secret": "proxy-secret",
          "x-secondhome-client-ip": "1.2.3.4",
        },
      }),
    );
    expect(throttled.status).toBe(429);
  });
});

describe("send-connection-request known_friend flow", () => {
  const REQ_USER = "11111111-1111-4111-8111-111111111111";
  const REC_USER = "22222222-2222-4222-8222-222222222222";
  const HH_REQ = "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const HH_REC = "bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const TEST_APPLE_APP_ID = "TEAM123.app.secondhome.mobile";

  async function makeKnownFriendFixture() {
    const redis = createInMemoryRedis();
    const { db, households, users, connections } = createInMemoryDb({
      "jwt-req": { id: REQ_USER, phone: "+12105550101" },
      "jwt-rec": { id: REC_USER, phone: "+12105550102" },
    });
    households.set(HH_REQ, {
      id: HH_REQ,
      display_label: "Requester Household",
      life_stage: "couple",
      exact_current_geog: { type: "Point", coordinates: [-98.57, 29.51] },
      public_current_geog: { type: "Point", coordinates: [-98.56, 29.52] },
      h3_index_res7: "874896c00ffffff",
      neighborhood_name: "Medical Center",
      invite_code: "reqinv01",
      is_verified_local: true,
    });
    households.set(HH_REC, {
      id: HH_REC,
      display_label: "Recipient Household",
      life_stage: "couple",
      exact_current_geog: { type: "Point", coordinates: [-98.48, 29.64] },
      public_current_geog: { type: "Point", coordinates: [-98.49, 29.63] },
      h3_index_res7: "874896c01ffffff",
      neighborhood_name: "Stone Oak",
      invite_code: "recinv02",
      is_verified_local: false,
    });
    users.set(REQ_USER, {
      id: REQ_USER,
      household_id: HH_REQ,
      status: "active",
      last_verified_at: "2026-12-24T10:00:00.000Z",
    });
    users.set(REC_USER, {
      id: REC_USER,
      household_id: HH_REC,
      status: "active",
      last_verified_at: "2026-12-24T10:00:00.000Z",
    });

    const createdEvents: Array<{
      connectionId: string;
      recipientId: string;
      requesterId: string;
      relationshipType: "neighbor_intro" | "known_friend";
    }> = [];

    const handler = createSendConnectionRequestHandler({
      db,
      redis: redis.client,
      attestation: {
        redis: redis.client,
        mode: "enforce",
        appleAppId: TEST_APPLE_APP_ID,
      },
      onConnectionCreated: async (event) => {
        createdEvents.push(event);
      },
    });

    let seq = 1;
    async function sendWithAppleAttestation(payload: Record<string, unknown>) {
      const nonce = `kf_nonce_${seq++}_1234567890`;
      await redis.client.setEx(`auth_nonce:${REQ_USER}:${nonce}`, 60, "1");
      const attestation = await createAppleAttestationFixture({
        appleAppId: TEST_APPLE_APP_ID,
        userId: REQ_USER,
        keyId: btoa(`kf-key-${seq}`),
        nonce,
        payload,
        signCount: 1,
        redis: redis.client,
      });
      return handler(
        new Request("https://edge.local/send-connection-request", {
          method: "POST",
          headers: {
            Authorization: "Bearer jwt-req",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ...payload, attestation }),
        }),
      );
    }

    return { connections, createdEvents, sendWithAppleAttestation };
  }

  it("accepts omitted icebreakerText for known_friend and passes relationshipType to callback", async () => {
    const { connections, createdEvents, sendWithAppleAttestation } = await makeKnownFriendFixture();
    const res = await sendWithAppleAttestation({
      recipientId: REC_USER,
      relationshipType: "known_friend",
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { relationshipType: string; status: string };
    expect(body.status).toBe("pending");
    expect(body.relationshipType).toBe("known_friend");
    expect(connections[0]?.relationship_type).toBe("known_friend");
    expect(connections[0]?.icebreaker_text).toBeNull();
    expect(createdEvents[0]?.relationshipType).toBe("known_friend");
  });

  it("normalizes blank known_friend note to null and trims valid non-empty notes", async () => {
    const blank = await makeKnownFriendFixture();
    const blankRes = await blank.sendWithAppleAttestation({
      recipientId: REC_USER,
      relationshipType: "known_friend",
      icebreakerText: "   ",
    });
    expect(blankRes.status).toBe(201);
    expect(blank.connections[0]?.icebreaker_text).toBeNull();

    const noted = await makeKnownFriendFixture();
    const notedRes = await noted.sendWithAppleAttestation({
      recipientId: REC_USER,
      relationshipType: "known_friend",
      icebreakerText: "  From our Navratri group!  ",
    });
    expect(notedRes.status).toBe(201);
    expect(noted.connections[0]?.icebreaker_text).toBe("From our Navratri group!");
  });

  it("rejects URLs and phone numbers in known_friend notes and requires icebreaker for neighbor_intro", async () => {
    const fixture = await makeKnownFriendFixture();
    const urlRes = await fixture.sendWithAppleAttestation({
      recipientId: REC_USER,
      relationshipType: "known_friend",
      icebreakerText: "Check https://example.com",
    });
    expect(urlRes.status).toBe(400);

    const phoneRes = await fixture.sendWithAppleAttestation({
      recipientId: REC_USER,
      relationshipType: "known_friend",
      icebreakerText: "Text 210-555-0199",
    });
    expect(phoneRes.status).toBe(400);

    const defaultEmptyRes = await fixture.sendWithAppleAttestation({
      recipientId: REC_USER,
    });
    expect(defaultEmptyRes.status).toBe(400);
    expect(fixture.connections).toHaveLength(0);
  });
});

    for (const payload of joinBadPayloads) {
      const res = await joinHandler(
        new Request("https://edge.local/join-household", {
          method: "POST",
          headers: { Authorization: "Bearer jwt-u", "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_request" });
    }
  });
});

describe("update-household-location handler", () => {
  const USER_ADMIN = "10000000-0000-4000-8000-0000000000a1";

  async function makeRequest(
    redis: ReturnType<typeof createInMemoryRedis>,
    userId: string,
    nonce: string,
    gps: { lat: number; lng: number; accuracyMeters?: number; mocked?: boolean },
  ) {
    await redis.client.setEx(`auth_nonce:${userId}:${nonce}`, 60, "1");
    const body = { gps };
    const payloadHash = await sha256Hex(canonicalizeAttestationPayload(body));
    return new Request("https://edge.local/update-household-location", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-admin", "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        attestation: {
          platform: "android",
          nonce,
          token: "t",
          payloadHash,
        },
      }),
    });
  }

  it("updates household location for an existing admin inside San Antonio with static fuzzing", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb({
      "jwt-admin": { id: USER_ADMIN, phone: "+12105550199" },
    });
    await db.createHouseholdWithAdmin({
      displayLabel: "Admin Home",
      lifeStage: "couple",
      exactPoint: { lat: 29.51, lng: -98.57 },
      publicPoint: { lat: 29.52, lng: -98.56 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "Medical Center",
      userId: USER_ADMIN,
      firstName: "Aarav",
      avatarUrl: null,
      phoneE164: "+12105550199",
      ageBracket: "30s",
      hometownName: "Alkapuri, Vadodara",
      hometownDistrict: "Vadodara",
      hometownPoint: { lat: 22.3119, lng: 73.1723 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2023-11-14T20:00:00.000Z",
    });

    const handler = createUpdateHouseholdLocationHandler({
      db,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      latLngToH3Res7: () => "87489e64cffffff",
      rng: () => 0.5,
      nowMs: () => 1_700_000_100_000,
    });

    const res = await handler(
      await makeRequest(redis, USER_ADMIN, "update_loc_nonce_0001", {
        lat: 29.6512,
        lng: -98.4811,
        accuracyMeters: 12,
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.h3IndexRes7).toBe("87489e64cffffff");
    expect(json.publicLat).not.toBe(29.6512);
    expect(json.exact_current_geog).toBeUndefined();
  });

  it("maps ADMIN_REQUIRED to 403 and LOCATION_COOLDOWN_ACTIVE to 429", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb({
      "jwt-admin": { id: USER_ADMIN, phone: "+12105550199" },
    });
    await db.createHouseholdWithAdmin({
      displayLabel: "Shared Home",
      lifeStage: "couple",
      exactPoint: { lat: 29.51, lng: -98.57 },
      publicPoint: { lat: 29.52, lng: -98.56 },
      h3IndexRes7: "874880102ffffff",
      neighborhoodName: "Medical Center",
      userId: USER_ADMIN,
      firstName: "Meera",
      avatarUrl: null,
      phoneE164: "+12105550199",
      ageBracket: "30s",
      hometownName: "Alkapuri, Vadodara",
      hometownDistrict: "Vadodara",
      hometownPoint: { lat: 22.3119, lng: 73.1723 },
      interests: [],
      status: "active",
      whatsappAlertsOptIn: false,
      lastVerifiedAt: "2026-12-01T00:00:00.000Z",
    });

    const nonAdminHandler = createUpdateHouseholdLocationHandler({
      db: {
        ...db,
        async updateHouseholdLocationAtomic() {
          throw new Error("ADMIN_REQUIRED: Only the household admin can update.");
        },
      },
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      latLngToH3Res7: () => "87489e64cffffff",
    });
    const forbiddenRes = await nonAdminHandler(
      await makeRequest(redis, USER_ADMIN, "update_loc_nonce_0002", {
        lat: 29.5124,
        lng: -98.5742,
        accuracyMeters: 10,
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    const cooldownHandler = createUpdateHouseholdLocationHandler({
      db: {
        ...db,
        async updateHouseholdLocationAtomic() {
          throw new Error("LOCATION_COOLDOWN_ACTIVE: wait 30 days");
        },
      },
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      latLngToH3Res7: () => "87489e64cffffff",
    });
    const cooldownRes = await cooldownHandler(
      await makeRequest(redis, USER_ADMIN, "update_loc_nonce_0003", {
        lat: 29.5124,
        lng: -98.5742,
        accuracyMeters: 10,
      }),
    );
    expect(cooldownRes.status).toBe(429);
  });

  it("rejects users without a household (404) and coordinates outside San Antonio (422)", async () => {
    const redis = createInMemoryRedis();
    const { db } = createInMemoryDb({
      "jwt-admin": { id: USER_ADMIN, phone: "+12105550199" },
    });
    const handler = createUpdateHouseholdLocationHandler({
      db,
      redis: redis.client,
      attestation: { redis: redis.client, mode: "dev_bypass" },
      latLngToH3Res7: () => "87489e64cffffff",
    });

    const missingRes = await handler(
      await makeRequest(redis, USER_ADMIN, "update_loc_nonce_0004", {
        lat: 29.5124,
        lng: -98.5742,
        accuracyMeters: 10,
      }),
    );
    expect(missingRes.status).toBe(404);

    const outsideRes = await handler(
      await makeRequest(redis, USER_ADMIN, "update_loc_nonce_0005", {
        lat: 30.2672,
        lng: -97.7431,
        accuracyMeters: 10,
      }),
    );
    expect(outsideRes.status).toBe(422);
>>>>>>> 05c40fe (feat(mobile,supabase): resolve UX polish, unblock families, and location editing issues)
  });
});
