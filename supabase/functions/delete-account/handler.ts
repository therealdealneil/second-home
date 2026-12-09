import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";
import { DeleteAccountRequestSchema } from "../_shared/validation.ts";

export type AppleRevocationOutcome = "revoked" | "not_applicable" | "manual_required";

export type DeleteAccountDeps = {
  getAuthUser: (token: string) => Promise<{ id: string; isAppleProvider?: boolean } | null>;
  deleteAuthUser: (userId: string) => Promise<void>;
  revokeAppleAuthorization?: (params: {
    userId: string;
    appleRefreshToken?: string;
    appleAuthorizationCode?: string;
  }) => Promise<"revoked" | "manual_required">;
};

export function createDeleteAccountHandler(deps: DeleteAccountDeps) {
  return async function handleDeleteAccount(req: Request): Promise<Response> {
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

    let authUser: { id: string; isAppleProvider?: boolean } | null;
    try {
      authUser = await deps.getAuthUser(token);
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to verify session.");
    }
    if (!authUser) {
      return errorResponse(401, "unauthorized", "Invalid or expired session.");
    }

    let appleRefreshToken: string | undefined;
    let appleAuthorizationCode: string | undefined;
    const contentLength = req.headers.get("content-length");
    const hasBody = Boolean(req.body) && contentLength !== "0";
    if (hasBody) {
      const bodyResult = await parseJsonBody(req, 65_536, { allowEmpty: true });
      if (!bodyResult.ok) {
        return bodyResult.response;
      }
      if (bodyResult.data !== undefined) {
        const parsed = DeleteAccountRequestSchema.safeParse(bodyResult.data);
        if (!parsed.success) {
          return errorResponse(400, "invalid_request", "Invalid account deletion payload.");
        }
        appleRefreshToken = parsed.data.appleRefreshToken;
        appleAuthorizationCode = parsed.data.appleAuthorizationCode;
      }
    }

    let appleRevocation: AppleRevocationOutcome = "not_applicable";
    if (authUser.isAppleProvider) {
      if (deps.revokeAppleAuthorization) {
        try {
          appleRevocation = await deps.revokeAppleAuthorization({
            userId: authUser.id,
            appleRefreshToken,
            appleAuthorizationCode,
          });
        } catch {
          // Account deletion must proceed even when Apple's revocation endpoint is unreachable;
          // return manual_required so the client can present Apple's documented fallback steps.
          appleRevocation = "manual_required";
        }
      } else {
        appleRevocation = "manual_required";
      }
    }

    try {
      // Deleting the auth user cascades to public.users, where the AFTER DELETE
      // trigger atomically deletes orphaned households or promotes the next admin.
      await deps.deleteAuthUser(authUser.id);
    } catch {
      return errorResponse(500, "delete_account_failed", "Unable to delete account right now.");
    }

    return jsonResponse({ deleted: true, appleRevocation }, 200);
  };
}
