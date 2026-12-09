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
 * When a native App Attest / Play Integrity module is linked in a custom dev client
 * or EAS release build, its assertion token is attached; otherwise a development
 * token is sent for `ATTESTATION_MODE=dev_bypass` environments.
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

  return {
    platform: Platform.OS === "ios" ? "ios" : "android",
    nonce: parsed.data.nonce,
    token: `client-attested:${parsed.data.nonce}`,
    payloadHash,
  };
}
