import {
  type AttestationDeps,
  sha256Hex,
  verifyRequestAttestation,
} from "../_shared/attestation.ts";
import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";
import {
  buildRateLimitHeaders,
  type DualRateLimitResult,
  enforceDualSlidingWindowLimit,
  rateLimitExceededResponse,
} from "../_shared/rateLimit.ts";
import type { UpstashRedisClient } from "../_shared/redis.ts";
import type { EdgeDbAdapter } from "../_shared/supabase.ts";
import {
  SendSmsOtpRequestSchema,
  SMS_OTP_RATE_LIMIT_PER_DEVICE,
  SMS_OTP_RATE_LIMIT_PER_PHONE,
  SMS_OTP_RATE_LIMIT_WINDOW_SECONDS,
} from "../_shared/validation.ts";

export type SendSmsOtpDeps = {
  db: Pick<EdgeDbAdapter, "getAuthUser" | "triggerPhoneChangeOtp">;
  redis: Pick<UpstashRedisClient, "slidingWindowLimit" | "zRem">;
  attestation: AttestationDeps;
  nowMs?: () => number;
};

export function createSendSmsOtpHandler(deps: SendSmsOtpDeps) {
  return async function handleSendSmsOtp(req: Request): Promise<Response> {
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

    const parsed = SendSmsOtpRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid SMS OTP request payload.";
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

    const deviceAttestationId = `${parsed.data.attestation.platform}:${parsed.data.attestation.keyId ?? authUser.id}`;
    const [phoneHash, deviceHash] = await Promise.all([
      sha256Hex(parsed.data.phone),
      sha256Hex(deviceAttestationId),
    ]);

    const nowMs = (deps.nowMs ?? Date.now)();
    let rateResult: DualRateLimitResult;
    try {
      rateResult = await enforceDualSlidingWindowLimit({
        redis: deps.redis,
        primaryKey: `rl:sms_otp:phone:${phoneHash}`,
        secondaryKey: `rl:sms_otp:device:${deviceHash}`,
        primaryLimit: SMS_OTP_RATE_LIMIT_PER_PHONE,
        secondaryLimit: SMS_OTP_RATE_LIMIT_PER_DEVICE,
        windowSeconds: SMS_OTP_RATE_LIMIT_WINDOW_SECONDS,
        nowMs,
      });
    } catch {
      return errorResponse(
        503,
        "rate_limit_unavailable",
        "Unable to send verification code right now.",
      );
    }

    if (!rateResult.allowed) {
      return rateLimitExceededResponse(
        rateResult.limit,
        rateResult,
        nowMs,
        "Too many verification code requests. Please try again later.",
      );
    }

    const rateHeaders = buildRateLimitHeaders(rateResult.limit, rateResult);
    const otpResult = await deps.db.triggerPhoneChangeOtp(token, parsed.data.phone);
    if (!otpResult.ok) {
      return errorResponse(otpResult.status, otpResult.error, otpResult.message, {}, rateHeaders);
    }

    return jsonResponse({ sent: true }, 200, rateHeaders);
  };
}
