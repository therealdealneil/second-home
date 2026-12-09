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

      async revokeAppleAuthorization({ appleRefreshToken, appleAuthorizationCode }) {
        const appleClientId = Deno.env.get("APPLE_CLIENT_ID")?.trim();
        const appleClientSecret = Deno.env.get("APPLE_CLIENT_SECRET")?.trim();
        if (!appleClientId || !appleClientSecret) {
          return "manual_required";
        }

        let tokenToRevoke = appleRefreshToken;
        if (!tokenToRevoke && appleAuthorizationCode) {
          const exchangeParams = new URLSearchParams({
            client_id: appleClientId,
            client_secret: appleClientSecret,
            code: appleAuthorizationCode,
            grant_type: "authorization_code",
          });
          const tokenRes = await fetch("https://appleid.apple.com/auth/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: exchangeParams.toString(),
          });
          if (!tokenRes.ok) {
            return "manual_required";
          }
          const tokenJson = (await tokenRes.json().catch(() => null)) as {
            refresh_token?: unknown;
          } | null;
          if (typeof tokenJson?.refresh_token === "string" && tokenJson.refresh_token.length > 0) {
            tokenToRevoke = tokenJson.refresh_token;
          }
        }

        if (!tokenToRevoke) {
          return "manual_required";
        }

        const revokeParams = new URLSearchParams({
          client_id: appleClientId,
          client_secret: appleClientSecret,
          token: tokenToRevoke,
          token_type_hint: "refresh_token",
        });

        const revokeRes = await fetch("https://appleid.apple.com/auth/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: revokeParams.toString(),
        });

        return revokeRes.ok ? "revoked" : "manual_required";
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
