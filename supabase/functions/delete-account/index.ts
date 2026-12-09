import { createClient } from "jsr:@supabase/supabase-js@2";
import { withEdgeErrorBoundary } from "../_shared/env.ts";
import { errorResponse } from "../_shared/http.ts";
import { createDeleteAccountHandler } from "./handler.ts";

Deno.serve(
  withEdgeErrorBoundary(async (req: Request): Promise<Response> => {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return errorResponse(500, "server_configuration_error", "Server configuration error.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const handler = createDeleteAccountHandler({
      async getAuthUser(token) {
        const userClient = createClient(supabaseUrl, supabaseAnonKey, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data, error } = await userClient.auth.getUser();
        if (error || !data.user) {
          return null;
        }
        const providers = Array.isArray(data.user.app_metadata?.providers)
          ? (data.user.app_metadata.providers as unknown[])
          : [];
        const isAppleProvider =
          data.user.app_metadata?.provider === "apple" || providers.includes("apple");
        return { id: data.user.id, isAppleProvider };
      },

      async revokeAppleAuthorization({ appleRefreshToken }) {
        const appleClientId = Deno.env.get("APPLE_CLIENT_ID")?.trim();
        const appleClientSecret = Deno.env.get("APPLE_CLIENT_SECRET")?.trim();
        if (!appleRefreshToken || !appleClientId || !appleClientSecret) {
          return;
        }

        const params = new URLSearchParams({
          client_id: appleClientId,
          client_secret: appleClientSecret,
          token: appleRefreshToken,
          token_type_hint: "refresh_token",
        });

        await fetch("https://appleid.apple.com/auth/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: params.toString(),
        });
      },

      async deleteAuthUser(userId) {
        const { error } = await adminClient.auth.admin.deleteUser(userId);
        if (error) {
          throw error;
        }
      },
    });

    return handler(req);
  }),
);
