import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
} from "../_shared/http.ts";

export type DeleteAccountDeps = {
  getAuthUser: (token: string) => Promise<{ id: string } | null>;
  getUserHouseholdRole: (
    userId: string,
  ) => Promise<{ householdId: string; isHouseholdAdmin: boolean } | null>;
  deleteAuthUser: (userId: string) => Promise<void>;
  listRemainingHouseholdMembers: (householdId: string) => Promise<Array<{ id: string }>>;
  deleteHousehold: (householdId: string) => Promise<void>;
  promoteHouseholdAdmin: (userId: string, householdId: string) => Promise<void>;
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

    let authUser: { id: string } | null;
    try {
      authUser = await deps.getAuthUser(token);
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to verify session.");
    }
    if (!authUser) {
      return errorResponse(401, "unauthorized", "Invalid or expired session.");
    }

    let membership: { householdId: string; isHouseholdAdmin: boolean } | null;
    try {
      membership = await deps.getUserHouseholdRole(authUser.id);
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to look up account details.");
    }

    try {
      await deps.deleteAuthUser(authUser.id);
    } catch {
      return errorResponse(500, "delete_account_failed", "Unable to delete account right now.");
    }

    if (membership) {
      try {
        const remaining = await deps.listRemainingHouseholdMembers(membership.householdId);
        if (remaining.length === 0) {
          await deps.deleteHousehold(membership.householdId);
        } else if (membership.isHouseholdAdmin) {
          const nextAdmin = remaining[0];
          if (nextAdmin) {
            await deps.promoteHouseholdAdmin(nextAdmin.id, membership.householdId);
          }
        }
      } catch {
        // The user's auth record and public.users row are already deleted; avoid failing the
        // client deletion flow if post-cascade household cleanup hits a transient error.
      }
    }

    return jsonResponse({ deleted: true }, 200);
  };
}
