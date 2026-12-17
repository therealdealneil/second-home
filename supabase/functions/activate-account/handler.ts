const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const E164_REGEX = /^\+[1-9][0-9]{6,14}$/;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function normalizeE164(rawPhone: string): string | null {
  const trimmed = rawPhone.trim();
  const normalized = trimmed.startsWith("+") ? trimmed : `+${trimmed}`;
  return E164_REGEX.test(normalized) ? normalized : null;
}

export type ActivateAuthUser = {
  id: string;
  phone: string | null;
  phoneConfirmedAt: string | null;
};

export type ActivateExistingUser = {
  id: string;
  status: string;
  lastVerifiedAt: string | null;
};

export type ActivateAccountDeps = {
  getAuthUser: (authHeader: string) => Promise<ActivateAuthUser | null>;
  getExistingUser: (userId: string) => Promise<ActivateExistingUser | null>;
  activateQuarantinedUser: (params: {
    userId: string;
    phoneE164: string;
    verifiedAtIso: string;
  }) => Promise<{ status: string; householdId: string | null } | null>;
  onAccountActivated?: (householdId: string) => Promise<void>;
  scheduleBackgroundTask?: (task: Promise<unknown>) => void;
  nowIso?: () => string;
};

export function createActivateAccountHandler(deps: ActivateAccountDeps) {
  return async function handleActivateAccount(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: CORS_HEADERS });
    }

    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Missing authorization" }, 401);
    }

    let user: ActivateAuthUser | null;
    try {
      user = await deps.getAuthUser(authHeader);
    } catch {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    if (!user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    if (!user.phoneConfirmedAt || !user.phone) {
      return jsonResponse({ error: "SMS OTP verification required" }, 403);
    }

    const normalizedPhone = normalizeE164(user.phone);
    if (!normalizedPhone) {
      return jsonResponse({ error: "Verified phone number is invalid" }, 400);
    }

    let existingUser: ActivateExistingUser | null;
    try {
      existingUser = await deps.getExistingUser(user.id);
    } catch {
      return jsonResponse({ error: "Unable to verify account status" }, 500);
    }

    if (!existingUser) {
      return jsonResponse({
        status: "pending_household",
        phoneVerified: true,
      });
    }

    if (existingUser.status === "suspended") {
      return jsonResponse({ error: "Account is suspended" }, 403);
    }

    if (existingUser.status === "quarantined") {
      // Only newly onboarded accounts (never previously verified) may self-activate via OTP.
      // Accounts quarantined after prior verification (e.g. moderation/reports) require review.
      if (existingUser.lastVerifiedAt !== null) {
        return jsonResponse({ error: "Account is under review" }, 403);
      }

      let updatedUser: { status: string; householdId: string | null } | null;
      try {
        updatedUser = await deps.activateQuarantinedUser({
          userId: user.id,
          phoneE164: normalizedPhone,
          verifiedAtIso: (deps.nowIso ?? (() => new Date().toISOString()))(),
        });
      } catch {
        return jsonResponse({ error: "Unable to activate account" }, 500);
      }

      if (!updatedUser) {
        try {
          const rechecked = await deps.getExistingUser(user.id);
          if (rechecked?.status === "suspended") {
            return jsonResponse({ error: "Account is suspended" }, 403);
          }
          if (rechecked?.status === "active") {
            return jsonResponse({
              status: "active",
              phoneVerified: true,
            });
          }
        } catch {
          // Fall through to 500 below
        }
        return jsonResponse({ error: "Unable to activate account" }, 500);
      }

      if (updatedUser.status === "active" && updatedUser.householdId && deps.onAccountActivated) {
        const task = Promise.resolve(deps.onAccountActivated(updatedUser.householdId)).catch(
          () => undefined,
        );
        if (deps.scheduleBackgroundTask) {
          deps.scheduleBackgroundTask(task);
        }
      }

      return jsonResponse({
        status: updatedUser.status,
        phoneVerified: true,
      });
    }

    return jsonResponse({
      status: existingUser.status,
      phoneVerified: true,
    });
  };
}
