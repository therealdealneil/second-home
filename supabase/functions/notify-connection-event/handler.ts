import { z } from "zod";
import {
  errorResponse,
  extractBearerToken,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
} from "../_shared/http.ts";

const NotifyConnectionEventSchema = z.object({
  connectionId: z.string().uuid(),
  event: z.literal("accepted"),
});

export type NotifyConnectionEventDeps = {
  getAuthUser: (token: string) => Promise<{ id: string } | null>;
  getAcceptedConnectionForRecipient: (params: {
    connectionId: string;
    recipientUserId: string;
  }) => Promise<{
    requesterId: string;
    recipientFirstName: string;
    recipientHouseholdId: string;
    relationshipType?: "neighbor_intro" | "known_friend";
  } | null>;
  claimNotificationDispatch?: (params: {
    connectionId: string;
    event: "accepted";
  }) => Promise<boolean>;
  releaseNotificationDispatch?: (params: {
    connectionId: string;
    event: "accepted";
  }) => Promise<void>;
  sendPushToUser: (params: {
    recipientUserId: string;
    title: string;
    body: string;
    data: Record<string, unknown>;
  }) => Promise<boolean | void>;
};

export function createNotifyConnectionEventHandler(deps: NotifyConnectionEventDeps) {
  return async function handleNotifyConnectionEvent(req: Request): Promise<Response> {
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

    const bodyResult = await parseJsonBody(req);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = NotifyConnectionEventSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse(400, "invalid_request", "Invalid notification event payload.");
    }

    let details: Awaited<ReturnType<typeof deps.getAcceptedConnectionForRecipient>>;
    try {
      details = await deps.getAcceptedConnectionForRecipient({
        connectionId: parsed.data.connectionId,
        recipientUserId: authUser.id,
      });
    } catch {
      return errorResponse(503, "service_unavailable", "Unable to verify connection event.");
    }

    if (!details) {
      return errorResponse(404, "connection_not_found", "Accepted connection not found.");
    }

    if (deps.claimNotificationDispatch) {
      let claimed: boolean;
      try {
        claimed = await deps.claimNotificationDispatch({
          connectionId: parsed.data.connectionId,
          event: parsed.data.event,
        });
      } catch {
        return errorResponse(503, "service_unavailable", "Unable to claim notification dispatch.");
      }
      if (!claimed) {
        return jsonResponse({ ok: true, deduplicated: true }, 200);
      }
    }

    let pushSucceeded = false;
    try {
      const isKnownFriend = details.relationshipType === "known_friend";
      const sendResult = await deps.sendPushToUser({
        recipientUserId: details.requesterId,
        title: isKnownFriend
          ? `${details.recipientFirstName} confirmed your connection!`
          : `${details.recipientFirstName} accepted your introduction!`,
        body: isKnownFriend
          ? "You're now connected in your Second Home circle."
          : "Tap to message them on WhatsApp.",
        data: {
          type: "connection_accepted",
          connectionId: parsed.data.connectionId,
          householdId: details.recipientHouseholdId,
        },
      });
      pushSucceeded = sendResult !== false;
    } catch {
      pushSucceeded = false;
    }

    if (!pushSucceeded) {
      if (deps.releaseNotificationDispatch) {
        await deps
          .releaseNotificationDispatch({
            connectionId: parsed.data.connectionId,
            event: parsed.data.event,
          })
          .catch(() => undefined);
      }
      return errorResponse(503, "notification_failed", "Unable to deliver notification.");
    }

    return jsonResponse({ ok: true }, 200);
  };
}
