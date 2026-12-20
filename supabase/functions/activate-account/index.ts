import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  dispatchNewHouseholdMatchAlerts,
  scheduleEdgeBackgroundTask,
} from "../_shared/notifications.ts";
import { createActivateAccountHandler } from "./handler.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Server configuration error" }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const handler = createActivateAccountHandler({
    async getAuthUser(authHeader) {
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const {
        data: { user },
        error,
      } = await userClient.auth.getUser();
      if (error || !user) {
        return null;
      }
      return {
        id: user.id,
        phone: user.phone ?? null,
        phoneConfirmedAt: user.phone_confirmed_at ?? null,
      };
    },
    async getExistingUser(userId) {
      const { data, error } = await adminClient
        .from("users")
        .select("id, status, last_verified_at")
        .eq("id", userId)
        .maybeSingle();
      if (error) {
        throw error;
      }
      if (!data) {
        return null;
      }
      return {
        id: String(data.id),
        status: String(data.status),
        lastVerifiedAt: typeof data.last_verified_at === "string" ? data.last_verified_at : null,
      };
    },
    async activateQuarantinedUser({ userId, phoneE164, verifiedAtIso }) {
      const { data, error } = await adminClient
        .from("users")
        .update({
          status: "active",
          phone_e164: phoneE164,
          last_verified_at: verifiedAtIso,
        })
        .eq("id", userId)
        .eq("status", "quarantined")
        .is("last_verified_at", null)
        .select("status, household_id")
        .single();
      if (error || !data) {
        return null;
      }
      return {
        status: String(data.status),
        householdId: typeof data.household_id === "string" ? data.household_id : null,
      };
    },
    onAccountActivated: (householdId) =>
      dispatchNewHouseholdMatchAlerts(householdId, { resetCursor: true }),
    scheduleBackgroundTask: scheduleEdgeBackgroundTask,
  });

  return handler(req);
});
