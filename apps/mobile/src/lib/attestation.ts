import {
  AuthChallengeResponseSchema,
  RegisterAppleKeyResponseSchema,
  buildAttestationChallengeInput,
  canonicalizeAttestationPayload,
  hexToBase64Url,
  type AttestationPayload,
} from "@second-home/shared";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { extractFunctionErrorMessage, requireSupabase } from "./auth";
import { getSupabaseClient } from "./supabase";

type ExpoAppIntegrityModule = typeof import("@expo/app-integrity");

const APPLE_ATTEST_KEY_PREFIX = "second_home.app_attest_key.";
const inFlightAppleEnrollments = new Map<string, Promise<string>>();
const appleUserRequestQueues = new Map<string, Promise<void>>();
let androidPreparePromise: Promise<void> | null = null;

function loadNativeAppIntegrity(): ExpoAppIntegrityModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@expo/app-integrity") as ExpoAppIntegrityModule;
  } catch {
    return null;
  }
}

function getAppleKeyStoreKey(userId: string): string {
  const sanitized = userId.replace(/[^A-Za-z0-9._-]/g, "_");
  return `${APPLE_ATTEST_KEY_PREFIX}${sanitized}`;
}

async function getCurrentAuthUserId(): Promise<string> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (error || !userId) {
    throw new Error("Sign in to verify your device before continuing.");
  }
  return userId;
}

async function fetchChallengeNonce(): Promise<string> {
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
  return parsed.data.nonce;
}

async function ensureAndroidIntegrityPrepared(appIntegrity: ExpoAppIntegrityModule): Promise<void> {
  const cloudProjectNumber = process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER?.trim();
  if (!cloudProjectNumber) {
    throw new Error(
      "Google Play Integrity is not configured (missing EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER).",
    );
  }

  if (!androidPreparePromise) {
    androidPreparePromise = appIntegrity
      .prepareIntegrityTokenProviderAsync(cloudProjectNumber)
      .catch((error: unknown) => {
        androidPreparePromise = null;
        throw error;
      });
  }

  return androidPreparePromise;
}

async function enrollAppleAppAttestKey(
  appIntegrity: ExpoAppIntegrityModule,
  userId: string,
): Promise<string> {
  const storeKey = getAppleKeyStoreKey(userId);
  const existing = await SecureStore.getItemAsync(storeKey);
  if (existing) {
    return existing;
  }

  const inFlight = inFlightAppleEnrollments.get(userId);
  if (inFlight) {
    return inFlight;
  }

  const enrollmentPromise = (async () => {
    const keyId = await appIntegrity.generateKeyAsync();
    const enrollNonce = await fetchChallengeNonce();
    // IntegrityModule.swift hashes `challenge.utf8` with SHA-256 internally,
    // matching `registerAppleAppAttestKey` which expects `SHA256(nonce)`.
    const attestationObject = await appIntegrity.attestKeyAsync(keyId, enrollNonce);

    const supabase = requireSupabase();
    const { data, error } = await supabase.functions.invoke("auth-challenge", {
      method: "POST",
      body: {
        action: "register_apple_key",
        keyId,
        attestationObject,
        nonce: enrollNonce,
      },
    });

    if (error) {
      const message = await extractFunctionErrorMessage(
        error,
        "Unable to register device attestation key.",
      );
      throw new Error(message);
    }

    const parsed = RegisterAppleKeyResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("Unexpected response while registering device attestation key.");
    }

    await SecureStore.setItemAsync(storeKey, parsed.data.keyId);
    return parsed.data.keyId;
  })().finally(() => {
    inFlightAppleEnrollments.delete(userId);
  });

  inFlightAppleEnrollments.set(userId, enrollmentPromise);
  return enrollmentPromise;
}

/**
 * Clears the locally stored Apple App Attest key for the given user (or the
 * current authenticated user) so the next protected write re-enrolls cleanly.
 * When `expectedKeyId` is provided, only deletes the stored key if it still matches.
 */
export async function clearStoredAppleAttestKey(
  userId?: string,
  expectedKeyId?: string,
): Promise<void> {
  if (Platform.OS !== "ios") {
    return;
  }
  let targetUserId = userId;
  if (!targetUserId) {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return;
    }
    const { data } = await supabase.auth.getSession();
    targetUserId = data.session?.user?.id;
  }
  if (!targetUserId) {
    return;
  }
  const storeKey = getAppleKeyStoreKey(targetUserId);
  if (expectedKeyId) {
    const current = await SecureStore.getItemAsync(storeKey).catch(() => null);
    if (current !== expectedKeyId) {
      return;
    }
  }
  await SecureStore.deleteItemAsync(storeKey).catch(() => undefined);
}

function enqueueAppleUserRequest<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = appleUserRequestQueues.get(userId) ?? Promise.resolve();
  const result = previous.then(task);
  const nextTail = result.then(
    () => undefined,
    () => undefined,
  );
  appleUserRequestQueues.set(userId, nextTail);
  void nextTail.finally(() => {
    if (appleUserRequestQueues.get(userId) === nextTail) {
      appleUserRequestQueues.delete(userId);
    }
  });
  return result;
}

async function signIosNativeAssertion(
  appIntegrity: ExpoAppIntegrityModule,
  expectedUserId: string,
  payloadHash: string,
): Promise<AttestationPayload> {
  const currentUserId = await getCurrentAuthUserId();
  if (currentUserId !== expectedUserId) {
    throw new Error("Session changed before request completed.");
  }

  const keyId = await enrollAppleAppAttestKey(appIntegrity, expectedUserId);
  const nonce = await fetchChallengeNonce();
  // IntegrityModule.swift hashes `challenge.utf8` with SHA-256 internally,
  // matching `verifyAppleAppAttest` which expects `SHA256("<nonce>:<payloadHash>")`.
  const challengeInput = buildAttestationChallengeInput(nonce, payloadHash);
  let token: string;
  try {
    token = await appIntegrity.generateAssertionAsync(keyId, challengeInput);
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : "";
    if (msg.includes("invalid key") || msg.includes("invalidkey")) {
      await clearStoredAppleAttestKey(expectedUserId, keyId);
    }
    throw error;
  }

  const postSignUserId = await getCurrentAuthUserId();
  if (postSignUserId !== expectedUserId) {
    throw new Error("Session changed before request completed.");
  }

  return {
    platform: "ios",
    nonce,
    token,
    keyId,
    payloadHash,
  };
}

/**
 * Silently warms up Google Play Integrity on Android at app launch so
 * subsequent protected writes do not block on provider initialization.
 */
export async function warmUpDeviceAttestation(): Promise<void> {
  if (Platform.OS !== "android") {
    return;
  }
  const appIntegrity = loadNativeAppIntegrity();
  if (!appIntegrity) {
    return;
  }
  if (!process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER?.trim()) {
    return;
  }
  await ensureAndroidIntegrityPrepared(appIntegrity).catch(() => undefined);
}

/**
 * Fetches a single-use 60-second challenge nonce from `GET /auth-challenge`,
 * binds it to a deterministic SHA-256 digest of the request payload, and signs
 * it via Apple App Attest (iOS) or Google Play Integrity (Android).
 *
 * In `__DEV__` builds only, falls back to `client-attested:<nonce>` when native
 * hardware attestation is unavailable (e.g. iOS Simulator, Expo Go, or missing
 * Android Play Integrity project configuration). Release builds (`!__DEV__`)
 * always require native attestation.
 */
export async function buildSignedAttestation(
  payloadWithoutAttestation: Record<string, unknown>,
): Promise<AttestationPayload> {
  const canonical = canonicalizeAttestationPayload(payloadWithoutAttestation);
  const payloadHash = (
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, canonical)
  ).toLowerCase();

  const appIntegrity = loadNativeAppIntegrity();

  if (Platform.OS === "ios") {
    if (appIntegrity?.isSupported) {
      const userId = await getCurrentAuthUserId();
      return signIosNativeAssertion(appIntegrity, userId, payloadHash);
    }

    if (!__DEV__) {
      throw new Error("Apple App Attest is not supported on this device.");
    }

    const nonce = await fetchChallengeNonce();
    return {
      platform: "ios",
      nonce,
      token: `client-attested:${nonce}`,
      payloadHash,
    };
  }

  if (Platform.OS === "android") {
    const cloudProjectNumber = process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER?.trim();
    if (appIntegrity && cloudProjectNumber) {
      await ensureAndroidIntegrityPrepared(appIntegrity);
      const nonce = await fetchChallengeNonce();
      const challengeInput = buildAttestationChallengeInput(nonce, payloadHash);
      const bindingHex = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        challengeInput,
      );
      const requestHash = hexToBase64Url(bindingHex);
      let token: string;
      try {
        token = await appIntegrity.requestIntegrityCheckAsync(requestHash);
      } catch (error) {
        androidPreparePromise = null;
        throw error;
      }
      return {
        platform: "android",
        nonce,
        token,
        payloadHash,
      };
    }

    if (!__DEV__) {
      throw new Error("Google Play Integrity is unavailable on this device.");
    }

    const nonce = await fetchChallengeNonce();
    return {
      platform: "android",
      nonce,
      token: `client-attested:${nonce}`,
      payloadHash,
    };
  }

  if (!__DEV__) {
    throw new Error("Native device attestation is required in release builds.");
  }

  const nonce = await fetchChallengeNonce();
  return {
    platform: "android",
    nonce,
    token: `client-attested:${nonce}`,
    payloadHash,
  };
}

/**
 * Signs `payloadWithoutAttestation` and executes `runRequest` while holding a
 * per-user queue on iOS App Attest so key enrollment, monotonic `signCount`
 * assertions, and replacement-key transitions never arrive at the server out of order.
 */
export async function runWithAttestedRequest<T>(
  payloadWithoutAttestation: Record<string, unknown>,
  runRequest: (attestation: AttestationPayload, initiatingUserId: string | null) => Promise<T>,
): Promise<T> {
  const appIntegrity = loadNativeAppIntegrity();
  if (Platform.OS === "ios" && appIntegrity?.isSupported) {
    const userId = await getCurrentAuthUserId();
    const canonical = canonicalizeAttestationPayload(payloadWithoutAttestation);
    const payloadHash = (
      await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, canonical)
    ).toLowerCase();

    return enqueueAppleUserRequest(userId, async () => {
      const attestation = await signIosNativeAssertion(appIntegrity, userId, payloadHash);
      return runRequest(attestation, userId);
    });
  }

  const supabase = getSupabaseClient();
  const initiatingUserId = supabase
    ? ((await supabase.auth.getSession()).data.session?.user?.id ?? null)
    : null;
  const attestation = await buildSignedAttestation(payloadWithoutAttestation);
  return runRequest(attestation, initiatingUserId);
}
