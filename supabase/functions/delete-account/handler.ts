import { z } from "zod";
import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";

const DeleteAccountBodySchema = z
  .object({
    appleRefreshToken: z.string().trim().min(1).max(4096).optional(),
  })
  .optional();

export type DeleteAccountDeps = {
  getAuthUser: (token: string) => Promise<{ id: string; isAppleProvider?: boolean } | null>;
  deleteAuthUser: (userId: string) => Promise<void>;
  revokeAppleAuthorization?: (params: {
    userId: string;
    appleRefreshToken?: string;
  }) => Promise<void>;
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
    const contentLength = req.headers.get("content-length");
    const hasBody = Boolean(req.body) && contentLength !== "0";
    if (hasBody) {
      const bodyResult = await parseJsonBody(req);
      if (bodyResult.ok) {
        const parsed = DeleteAccountBodySchema.safeParse(bodyResult.data);
        if (parsed.success) {
          appleRefreshToken = parsed.data?.appleRefreshToken;
        }
      }
    }

    if (authUser.isAppleProvider && deps.revokeAppleAuthorization) {
      await deps
        .revokeAppleAuthorization({
          userId: authUser.id,
          appleRefreshToken,
        })
        .catch(() => undefined);
    }

    try {
      // Deleting the auth user cascades to public.users, where the AFTER DELETE
      // trigger atomically deletes orphaned households or promotes the next admin.
      await deps.deleteAuthUser(authUser.id);
    } catch {
      return errorResponse(500, "delete_account_failed", "Unable to delete account right now.");
    }

    return jsonResponse({ deleted: true }, 200);
  };
}
