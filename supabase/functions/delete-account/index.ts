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
        return { id: data.user.id };
      },

      async getUserHouseholdRole(userId) {
        const { data, error } = await adminClient
          .from("users")
          .select("household_id, is_household_admin")
          .eq("id", userId)
          .maybeSingle();
        if (error) {
          throw error;
        }
        if (!data) {
          return null;
        }
        return {
          householdId: data.household_id as string,
          isHouseholdAdmin: Boolean(data.is_household_admin),
        };
      },

      async deleteAuthUser(userId) {
        const { error } = await adminClient.auth.admin.deleteUser(userId);
        if (error) {
          throw error;
        }
      },

      async listRemainingHouseholdMembers(householdId) {
        const { data, error } = await adminClient
          .from("users")
          .select("id")
          .eq("household_id", householdId)
          .order("created_at", { ascending: true })
          .limit(1);
        if (error) {
          throw error;
        }
        return (data ?? []).map((row) => ({ id: row.id as string }));
      },

      async deleteHousehold(householdId) {
        const { error } = await adminClient.from("households").delete().eq("id", householdId);
        if (error) {
          throw error;
        }
      },

      async promoteHouseholdAdmin(userId, householdId) {
        const { error } = await adminClient
          .from("users")
          .update({ is_household_admin: true })
          .eq("id", userId)
          .eq("household_id", householdId);
        if (error) {
          throw error;
        }
      },
    });

    return handler(req);
  }),
);
