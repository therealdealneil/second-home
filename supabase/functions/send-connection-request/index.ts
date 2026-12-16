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
      onConnectionCreated: async ({ connectionId, recipientId }) => {
        await notifyUserPush({
          recipientUserId: recipientId,
          title: "New neighbor introduction",
          body: "Someone from Gujarat nearby sent you a hello! Tap to view.",
          data: { type: "connection_request", connectionId },
        });
      },
      scheduleBackgroundTask: scheduleEdgeBackgroundTask,
    })(req);
  }),
);
