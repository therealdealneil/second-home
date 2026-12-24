import { loadEdgeRuntimeEnv, withEdgeErrorBoundary } from "../_shared/env.ts";
import { notifyUserPush, scheduleEdgeBackgroundTask } from "../_shared/notifications.ts";
import { createSendConnectionRequestHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary((req) => {
    const { db, redis, attestation } = loadEdgeRuntimeEnv({ needAttestation: true });
    return createSendConnectionRequestHandler({
      db,
      redis,
      attestation,
      onConnectionCreated: async ({ connectionId, recipientId, relationshipType }) => {
        const isKnownFriend = relationshipType === "known_friend";
        await notifyUserPush({
          recipientUserId: recipientId,
          title: isKnownFriend ? "Someone you know wants to connect" : "New neighbor introduction",
          body: isKnownFriend
            ? "A neighbor says you already know each other! Tap to confirm."
            : "Someone from Gujarat nearby sent you a hello! Tap to view.",
          data: { type: "connection_request", connectionId },
        });
      },
      scheduleBackgroundTask: scheduleEdgeBackgroundTask,
    })(req);
  }),
);
