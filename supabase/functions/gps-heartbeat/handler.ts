import { type AttestationDeps, verifyRequestAttestation } from "../_shared/attestation.ts";
import {
  detectCoordinatePrecisionAnomaly,
  evaluateImpossibleTravel,
  haversineDistanceMeters,
  HOMETOWN_VISIT_MAX_DISTANCE_METERS,
  isPointInGreaterSanAntonio,
  VERIFIED_LOCAL_MAX_DISTANCE_METERS,
} from "../_shared/geo.ts";
import { recordLastGpsFix, type LastGpsRecord } from "../_shared/gpsGate.ts";
import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";
import { buildRateLimitHeaders, rateLimitExceededResponse } from "../_shared/rateLimit.ts";
import type { SlidingWindowResult, UpstashRedisClient } from "../_shared/redis.ts";
import type { EdgeDbAdapter } from "../_shared/supabase.ts";
import {
  GPS_HEARTBEAT_RATE_LIMIT_PER_HOUR,
  GPS_HEARTBEAT_RATE_LIMIT_WINDOW_SECONDS,
  GpsHeartbeatRequestSchema,
  PIN_UPDATE_LOCK_SECONDS,
} from "../_shared/validation.ts";

export type GpsHeartbeatDeps = {
  db: Pick<
    EdgeDbAdapter,
    | "getAuthUser"
    | "getUserProfile"
    | "getHouseholdExactPoint"
    | "getUserHometownPoint"
    | "getUserTrustFlags"
    | "quarantineUser"
    | "setUserPinLock"
    | "setUserLastGps"
    | "recordGpsHeartbeat"
  >;
  redis: UpstashRedisClient;
  attestation: AttestationDeps;
  nowMs?: () => number;
};

export function createGpsHeartbeatHandler(deps: GpsHeartbeatDeps) {
  return async function handleGpsHeartbeat(req: Request): Promise<Response> {
    const preflight = handleCorsPreflight(req);
    if (preflight) {
      return preflight;
    }

    if (req.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Method not allowed.");
    }

    const token = extractBearerToken(req);
    if (!token) {
      return errorResponse(401, "unauthorized", "Authentication required.");
    }

    let authUser: Awaited<ReturnType<typeof deps.db.getAuthUser>>;
    try {
      authUser = await deps.db.getAuthUser(token);
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to verify session.");
    }
    if (!authUser) {
      return errorResponse(401, "unauthorized", "Invalid or expired session.");
    }

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = GpsHeartbeatRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid GPS heartbeat payload.";
      return errorResponse(400, "invalid_request", firstIssue);
    }

    const rawBody = bodyResult.data as Record<string, unknown>;
    const { attestation: _att, ...payloadWithoutAttestation } = rawBody;
    void _att;

    const attestationResult = await verifyRequestAttestation({
      userId: authUser.id,
      attestation: parsed.data.attestation,
      requestPayloadWithoutAttestation: payloadWithoutAttestation,
      deps: deps.attestation,
    });
    if (!attestationResult.ok) {
      return errorResponse(
        attestationResult.status,
        attestationResult.error,
        attestationResult.message,
      );
    }

    const nowMs = (deps.nowMs ?? Date.now)();
    let rateResult: SlidingWindowResult;
    try {
      rateResult = await deps.redis.slidingWindowLimit(
        `rl:gps_heartbeat:user:${authUser.id}`,
        GPS_HEARTBEAT_RATE_LIMIT_PER_HOUR,
        GPS_HEARTBEAT_RATE_LIMIT_WINDOW_SECONDS,
        nowMs,
      );
    } catch {
      return errorResponse(503, "rate_limit_unavailable", "Unable to process request right now.");
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        GPS_HEARTBEAT_RATE_LIMIT_PER_HOUR,
        rateResult,
        nowMs,
        "Too many location heartbeats. Please try again later.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(GPS_HEARTBEAT_RATE_LIMIT_PER_HOUR, rateResult);

    let lockActive: string | null;
    try {
      lockActive = await deps.redis.get(`pin_lock:${authUser.id}`);
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to verify security state.",
        {},
        rateHeaders,
      );
    }
    if (lockActive) {
      return errorResponse(
        403,
        "pin_updates_locked",
        "Location updates are temporarily locked for 24 hours.",
        {},
        rateHeaders,
      );
    }

    const { gps } = parsed.data;
    if (gps.mocked === true) {
      return errorResponse(
        403,
        "mock_gps_detected",
        "Disable mock location apps to verify your location.",
        {},
        rateHeaders,
      );
    }

    const precisionCheck = detectCoordinatePrecisionAnomaly(gps);
    const hasExactIntegerCoord = Number.isInteger(gps.lat) || Number.isInteger(gps.lng);
    const missingOrInvalidAccuracy =
      precisionCheck.reasons.includes("invalid_or_missing_accuracy") ||
      precisionCheck.reasons.includes("non_finite_coordinates");
    if (hasExactIntegerCoord || missingOrInvalidAccuracy) {
      try {
        await deps.db.quarantineUser(authUser.id);
      } catch {
        return errorResponse(
          503,
          "service_unavailable",
          "Unable to update security state.",
          {},
          rateHeaders,
        );
      }
      return errorResponse(
        403,
        "coordinate_precision_anomaly",
        "Unable to verify hardware GPS precision.",
        {},
        rateHeaders,
      );
    }

    const hbLockKey = `hb_lock:${authUser.id}`;
    const lockToken = crypto.randomUUID();
    let hbLockAcquired = false;
    try {
      hbLockAcquired = await deps.redis.setNxEx(hbLockKey, 10, lockToken);
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to verify location state right now.",
        {},
        rateHeaders,
      );
    }
    if (!hbLockAcquired) {
      return errorResponse(
        409,
        "heartbeat_in_progress",
        "A location heartbeat is already being processed.",
        {},
        rateHeaders,
      );
    }

    const verifyLeaseOwnership = async (): Promise<boolean> => {
      const currentOwner = await deps.redis.get(hbLockKey);
      return currentOwner === lockToken;
    };

    try {
      const profile = await deps.db.getUserProfile(authUser.id);
      if (!profile) {
        return errorResponse(
          404,
          "profile_not_found",
          "Complete onboarding before submitting location heartbeats.",
          {},
          rateHeaders,
        );
      }

      if (profile.status === "suspended") {
        return errorResponse(403, "account_suspended", "Account is suspended.", {}, rateHeaders);
      }

      if (profile.pin_locked_until) {
        const lockedUntilMs = Date.parse(profile.pin_locked_until);
        if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
          return errorResponse(
            403,
            "pin_updates_locked",
            "Location updates are temporarily locked for 24 hours.",
            {},
            rateHeaders,
          );
        }
      }

      let previousGps: LastGpsRecord | null = null;
      let redisReadFailed = false;
      try {
        const rawLastGps = await deps.redis.get(`last_gps:${authUser.id}`);
        if (rawLastGps) {
          const parsedLast = JSON.parse(rawLastGps) as Partial<LastGpsRecord>;
          if (
            typeof parsedLast.lat === "number" &&
            typeof parsedLast.lng === "number" &&
            typeof parsedLast.timestampMs === "number"
          ) {
            previousGps = {
              lat: parsedLast.lat,
              lng: parsedLast.lng,
              timestampMs: parsedLast.timestampMs,
            };
          }
        }
      } catch {
        redisReadFailed = true;
        previousGps = null;
      }

      if (!previousGps) {
        if (
          typeof profile.last_gps_lat === "number" &&
          typeof profile.last_gps_lng === "number" &&
          profile.last_gps_at
        ) {
          const parsedTs = Date.parse(profile.last_gps_at);
          if (Number.isFinite(parsedTs)) {
            previousGps = {
              lat: profile.last_gps_lat,
              lng: profile.last_gps_lng,
              timestampMs: parsedTs,
            };
          }
        } else if (redisReadFailed) {
          return errorResponse(
            503,
            "service_unavailable",
            "Unable to verify location history right now.",
            {},
            rateHeaders,
          );
        }
      }

      if (previousGps) {
        const travel = evaluateImpossibleTravel(previousGps, {
          lat: gps.lat,
          lng: gps.lng,
          timestampMs: nowMs,
        });
        if (travel.impossible) {
          if (!(await verifyLeaseOwnership())) {
            return errorResponse(
              409,
              "heartbeat_lock_expired",
              "Location verification timed out. Please retry.",
              {},
              rateHeaders,
            );
          }

          await deps.redis
            .setEx(`pin_lock:${authUser.id}`, PIN_UPDATE_LOCK_SECONDS, "1")
            .catch(() => undefined);

          const lockedUntilIso = new Date(nowMs + PIN_UPDATE_LOCK_SECONDS * 1000).toISOString();
          try {
            await deps.db.setUserPinLock(authUser.id, lockedUntilIso);
          } catch {
            return errorResponse(
              503,
              "service_unavailable",
              "Unable to persist security lock right now.",
              {},
              rateHeaders,
            );
          }

          return errorResponse(
            403,
            "impossible_travel",
            "Location change exceeded plausible travel speed. Pin updates locked for 24 hours.",
            {},
            rateHeaders,
          );
        }
      }

      const fixPoint = { lat: gps.lat, lng: gps.lng };
      const recordedAtIso = new Date(nowMs).toISOString();

      if (isPointInGreaterSanAntonio(fixPoint)) {
        const householdExact = await deps.db.getHouseholdExactPoint(profile.household_id);
        if (householdExact) {
          const distanceMeters = haversineDistanceMeters(fixPoint, householdExact);
          if (distanceMeters <= VERIFIED_LOCAL_MAX_DISTANCE_METERS) {
            if (!(await verifyLeaseOwnership())) {
              return errorResponse(
                409,
                "heartbeat_lock_expired",
                "Location verification timed out. Please retry.",
                {},
                rateHeaders,
              );
            }
            const flags = await deps.db.recordGpsHeartbeat({
              userId: profile.id,
              householdId: profile.household_id,
              heartbeatType: "san_antonio_local",
              distanceMeters,
              recordedAt: recordedAtIso,
              fixPoint,
            });
            await recordLastGpsFix(deps.redis, profile.id, fixPoint, nowMs).catch(() => undefined);
            return jsonResponse(
              {
                recorded: true,
                heartbeatType: "san_antonio_local",
                isVerifiedLocal: flags.isVerifiedLocal,
                isHometownVisitVerified: flags.isHometownVisitVerified,
              },
              200,
              rateHeaders,
            );
          }
        }
      } else {
        const hometownPoint = await deps.db.getUserHometownPoint(profile.id);
        if (hometownPoint) {
          const distanceMeters = haversineDistanceMeters(fixPoint, hometownPoint);
          if (distanceMeters <= HOMETOWN_VISIT_MAX_DISTANCE_METERS) {
            if (!(await verifyLeaseOwnership())) {
              return errorResponse(
                409,
                "heartbeat_lock_expired",
                "Location verification timed out. Please retry.",
                {},
                rateHeaders,
              );
            }
            const flags = await deps.db.recordGpsHeartbeat({
              userId: profile.id,
              householdId: profile.household_id,
              heartbeatType: "hometown_visit",
              distanceMeters,
              recordedAt: recordedAtIso,
              fixPoint,
            });
            await recordLastGpsFix(deps.redis, profile.id, fixPoint, nowMs).catch(() => undefined);
            return jsonResponse(
              {
                recorded: true,
                heartbeatType: "hometown_visit",
                isVerifiedLocal: flags.isVerifiedLocal,
                isHometownVisitVerified: flags.isHometownVisitVerified,
              },
              200,
              rateHeaders,
            );
          }
        }
      }

      if (!(await verifyLeaseOwnership())) {
        return errorResponse(
          409,
          "heartbeat_lock_expired",
          "Location verification timed out. Please retry.",
          {},
          rateHeaders,
        );
      }
      const flags = await deps.db.getUserTrustFlags(profile.id);
      await deps.db.setUserLastGps(profile.id, fixPoint, recordedAtIso);
      await recordLastGpsFix(deps.redis, profile.id, fixPoint, nowMs).catch(() => undefined);
      return jsonResponse(
        {
          recorded: false,
          heartbeatType: "none",
          isVerifiedLocal: flags.isVerifiedLocal,
          isHometownVisitVerified: flags.isHometownVisitVerified,
        },
        200,
        rateHeaders,
      );
    } catch {
      return errorResponse(
        503,
        "service_unavailable",
        "Unable to record location heartbeat right now.",
        {},
        rateHeaders,
      );
    } finally {
      await deps.redis.releaseLockIfOwner(hbLockKey, lockToken).catch(() => undefined);
    }
  };
}
