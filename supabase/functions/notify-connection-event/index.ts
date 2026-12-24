import { createClient } from "jsr:@supabase/supabase-js@2";
import { withEdgeErrorBoundary } from "../_shared/env.ts";
import { errorResponse } from "../_shared/http.ts";
import { notifyUserPush } from "../_shared/notifications.ts";
import { createUpstashRedisClient } from "../_shared/redis.ts";
import { createNotifyConnectionEventHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary(async (req: Request): Promise<Response> => {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const redisUrl = Deno.env.get("UPSTASH_REDIS_REST_URL");
    const redisToken = Deno.env.get("UPSTASH_REDIS_REST_TOKEN");

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey || !redisUrl || !redisToken) {
      return errorResponse(500, "server_configuration_error", "Server configuration error.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const redis = createUpstashRedisClient(redisUrl, redisToken);
    const claimToken = crypto.randomUUID();

    const handler = createNotifyConnectionEventHandler({
      async getAuthUser(token) {
        const userClient = createClient(supabaseUrl, supabaseAnonKey, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data, error } = await userClient.auth.getUser();
        if (error || !data.user) {
          return null;
        }
        return { id: data.user.id };
      },

      async getAcceptedConnectionForRecipient({ connectionId, recipientUserId }) {
        const { data: conn, error: connErr } = await adminClient
          .from("connections")
          .select("requester_id, recipient_id, status, relationship_type")
          .eq("id", connectionId)
          .eq("recipient_id", recipientUserId)
          .eq("status", "accepted")
          .maybeSingle();

        if (connErr) {
          throw connErr;
        }
        if (!conn) {
          return null;
        }

        const { data: recipient, error: recErr } = await adminClient
          .from("users")
          .select("first_name, household_id")
          .eq("id", recipientUserId)
          .maybeSingle();

        if (recErr) {
          throw recErr;
        }
        if (!recipient) {
          return null;
        }

        return {
          requesterId: conn.requester_id as string,
          recipientFirstName: recipient.first_name as string,
          recipientHouseholdId: recipient.household_id as string,
          relationshipType:
            conn.relationship_type === "known_friend" ? "known_friend" : "neighbor_intro",
        };
      },

      claimNotificationDispatch: async ({ connectionId, event }) =>
        redis.setNxEx(`notify:conn:${connectionId}:${event}`, 86_400, claimToken),

      releaseNotificationDispatch: async ({ connectionId, event }) => {
        await redis.releaseLockIfOwner(`notify:conn:${connectionId}:${event}`, claimToken);
      },

      async sendPushToUser(params) {
        return await notifyUserPush(params);
      },
    });

    return handler(req);
  }),
);
