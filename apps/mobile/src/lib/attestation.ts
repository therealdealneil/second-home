import {
  AuthChallengeResponseSchema,
  canonicalizeAttestationPayload,
  type AttestationPayload,
} from "@second-home/shared";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { extractFunctionErrorMessage, requireSupabase } from "./auth";

/**
 * Fetches a single-use 60-second challenge nonce from `GET /auth-challenge` and
 * binds it to a deterministic SHA-256 digest of the request payload.
 *
 * Currently attaches the `client-attested:<nonce>` development token accepted by
 * `ATTESTATION_MODE=dev_bypass` environments until native App Attest / Play
 * Integrity modules are linked for production `ATTESTATION_MODE=enforce`.
 */
export async function buildSignedAttestation(
  payloadWithoutAttestation: Record<string, unknown>,
): Promise<AttestationPayload> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.functions.invoke("auth-challenge", {
    method: "GET",
  });

  if (error) {
    const message = await extractFunctionErrorMessage(
      error,
      "Unable to obtain device verification challenge.",
    );
    throw new Error(message);
  }

  const parsed = AuthChallengeResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid device verification challenge response.");
  }

  const canonical = canonicalizeAttestationPayload(payloadWithoutAttestation);
  const payloadHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    canonical,
  );

  if (!__DEV__) {
    throw new Error(
      "Native device attestation (App Attest / Play Integrity) is required in release builds.",
    );
  }

  return {
    platform: Platform.OS === "ios" ? "ios" : "android",
    nonce: parsed.data.nonce,
    token: `client-attested:${parsed.data.nonce}`,
    payloadHash,
  };
}
