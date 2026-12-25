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

        const APPLE_REQUEST_TIMEOUT_MS = 5_000;

        async function postAppleForm<T>(
          url: string,
          params: URLSearchParams,
          handleResponse: (res: Response) => Promise<T>,
        ): Promise<T> {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), APPLE_REQUEST_TIMEOUT_MS);
          try {
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: params.toString(),
              signal: controller.signal,
            });
            return await handleResponse(res);
          } finally {
            clearTimeout(timer);
          }
        }

        try {
          let tokenToRevoke = appleRefreshToken;
          if (!tokenToRevoke && appleAuthorizationCode) {
            const exchangeParams = new URLSearchParams({
              client_id: appleClientId,
              client_secret: appleClientSecret,
              code: appleAuthorizationCode,
              grant_type: "authorization_code",
            });
            const exchangedToken = await postAppleForm(
              "https://appleid.apple.com/auth/token",
              exchangeParams,
              async (tokenRes) => {
                if (!tokenRes.ok) {
                  await tokenRes.body?.cancel().catch(() => undefined);
                  return null;
                }
                const tokenJson = (await tokenRes.json().catch(() => null)) as {
                  refresh_token?: unknown;
                } | null;
                return typeof tokenJson?.refresh_token === "string" &&
                  tokenJson.refresh_token.length > 0
                  ? tokenJson.refresh_token
                  : null;
              },
            );
            if (!exchangedToken) {
              return "manual_required";
            }
            tokenToRevoke = exchangedToken;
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

          return await postAppleForm(
            "https://appleid.apple.com/auth/revoke",
            revokeParams,
            async (revokeRes) => {
              await revokeRes.body?.cancel().catch(() => undefined);
              return revokeRes.ok ? "revoked" : "manual_required";
            },
          );
        } catch {
          return "manual_required";
        }
      },

      async cleanupUserStorage(userId) {
        const bucket = adminClient.storage.from("avatars");
        const MAX_ITERATIONS = 20;
        const PAGE_SIZE = 100;
        for (let i = 0; i < MAX_ITERATIONS; i += 1) {
          const { data: items, error: listErr } = await bucket.list(userId, { limit: PAGE_SIZE });
          if (listErr || !items || items.length === 0) {
            break;
          }
          const paths = items
            .filter(
              (item) => item.id !== null && typeof item.name === "string" && item.name.length > 0,
            )
            .map((item) => `${userId}/${item.name}`);
          if (paths.length === 0) {
            break;
          }
          const { error: removeErr } = await bucket.remove(paths);
          if (removeErr) {
            break;
          }
          if (items.length < PAGE_SIZE) {
            break;
          }
        }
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
