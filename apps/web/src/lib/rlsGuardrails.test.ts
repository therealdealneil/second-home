import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(__dirname, "../../../../supabase/migrations");

function readAllMigrations(): Array<{ name: string; sql: string }> {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  return files.map((name) => ({
    name,
    sql: fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8"),
  }));
}

function extractNamedConstraintCheck(sql: string, constraintName: string): string | null {
  const headerPattern = new RegExp(`add\\s+constraint\\s+${constraintName}\\s+check\\s*\\(`, "i");
  const match = headerPattern.exec(sql);
  if (!match) {
    return null;
  }
  const startIdx = match.index + match[0].length;
  let depth = 1;
  let inSingleQuote = false;
  for (let i = startIdx; i < sql.length; i += 1) {
    const ch = sql[i];
    if (inSingleQuote) {
      if (ch === "'" && sql[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return sql.slice(startIdx, i);
      }
    }
  }
  return null;
}

describe("Supabase migration RLS and privacy guardrails", () => {
  const migrations = readAllMigrations();
  const combinedSql = migrations.map((m) => m.sql).join("\n");

  it("enables RLS on every public table in the same migration that creates it", () => {
    let totalTablesChecked = 0;
    for (const { name, sql } of migrations) {
      const tableMatches = [
        ...sql.matchAll(
          /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?\s*\(/gi,
        ),
      ];
      for (const match of tableMatches) {
        totalTablesChecked += 1;
        const tableName = match[1];
        const rlsPattern = new RegExp(
          `alter\\s+table\\s+(?:"?public"?\\.)?"?${tableName}"?\\s+enable\\s+row\\s+level\\s+security`,
          "i",
        );
        expect(sql, `${name} must enable RLS on public.${tableName}`).toMatch(rlsPattern);
      }
    }
    expect(totalTablesChecked).toBeGreaterThan(0);
  });

  it("never grants column or table-level SELECT/ALL privileges on exact_current_geog, phone_e164, or invite_code to anon/authenticated", () => {
    const grantColumnStatements = [
      ...combinedSql.matchAll(
        /grant\s+[^;]*?\(([^;()]*)\)\s*on\s+(?:table\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?\s+to\s+([^;]+);/gi,
      ),
    ];
    for (const match of grantColumnStatements) {
      const cols = (match[1] ?? "").toLowerCase();
      const targetRoles = (match[3] ?? "")
        .toLowerCase()
        .split(",")
        .map((r) => r.trim());
      if (
        targetRoles.includes("anon") ||
        targetRoles.includes("authenticated") ||
        targetRoles.includes("public")
      ) {
        expect(cols).not.toContain("exact_current_geog");
        expect(cols).not.toContain("phone_e164");
        expect(cols).not.toContain("invite_code");
      }
    }

    // Check schema-wide `grant ... on all tables in schema public` statements.
    const schemaGrantMatches = [
      ...combinedSql.matchAll(
        /grant\s+(?:all(?:\s+privileges)?|select)\s+on\s+all\s+tables\s+in\s+schema\s+"?public"?\s+to\s+([^;]+);/gi,
      ),
    ];
    for (const match of schemaGrantMatches) {
      const roles = (match[1] ?? "")
        .toLowerCase()
        .split(",")
        .map((r) => r.trim());
      expect(roles).not.toContain("anon");
      expect(roles).not.toContain("authenticated");
      expect(roles).not.toContain("public");
    }

    // Also verify no unrevoked table-level SELECT/ALL grant exists on sensitive tables.
    for (const sensitiveTable of ["households", "users"] as const) {
      const stmtPattern = new RegExp(
        `(grant|revoke)\\s+(?:all(?:\\s+privileges)?|select)\\s+on\\s+(?:table\\s+)?(?:"?public"?\\.)?"?${sensitiveTable}"?\\s+(?:to|from)\\s+([^;]+);`,
        "gi",
      );
      const grantedRoles = new Set<string>();
      for (const { sql } of migrations) {
        for (const stmt of sql.matchAll(stmtPattern)) {
          const action = (stmt[1] ?? "").toLowerCase();
          const roles = (stmt[2] ?? "")
            .toLowerCase()
            .split(",")
            .map((r) => r.trim())
            .filter(Boolean);
          for (const role of roles) {
            if (role !== "anon" && role !== "authenticated" && role !== "public") {
              continue;
            }
            if (action === "grant") {
              grantedRoles.add(role);
            } else {
              grantedRoles.delete(role);
            }
          }
        }
      }
      expect(
        [...grantedRoles],
        `public.${sensitiveTable} must not have an unrevoked table-level SELECT/ALL grant to anon/authenticated/public`,
      ).toEqual([]);
    }
  });

  it("enforces k-anonymity >= 2 in web_h3_density_view and sets search_path on SECURITY DEFINER functions", () => {
    const viewDefinitions = [
      ...combinedSql.matchAll(
        /create\s+(?:or\s+replace\s+)?view\s+public\.web_h3_density_view\s+as\s+([\s\S]*?);/gi,
      ),
    ];
    expect(viewDefinitions.length).toBeGreaterThan(0);
    const finalViewDefinition = viewDefinitions[viewDefinitions.length - 1]?.[1] ?? "";
    expect(finalViewDefinition).toMatch(/having\s+count\s*\(\s*distinct\s+h\.id\s*\)\s*>=\s*2/i);

    const securityDefinerBlocks = [
      ...combinedSql.matchAll(
        /create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)[^$]{0,2500}?security\s+definer[^$]{0,120}?as\s+\$\$/gi,
      ),
    ];
    expect(securityDefinerBlocks.length).toBeGreaterThan(0);
    for (const match of securityDefinerBlocks) {
      expect(match[0], `SECURITY DEFINER function ${match[1]} must set search_path`).toMatch(
        /set\s+search_path\s*=/i,
      );
    }

    const auditedFnNames = new Set(securityDefinerBlocks.map((m) => (m[1] ?? "").toLowerCase()));
    for (const fnName of [
      "list_my_connections",
      "list_my_connected_households",
      "withdraw_connection_request",
      "get_whatsapp_handoff_link",
      "update_my_profile",
    ] as const) {
      expect(
        auditedFnNames.has(fnName),
        `Expected ${fnName} to be captured by SECURITY DEFINER audit`,
      ).toBe(true);
      const revokePattern = new RegExp(
        `revoke\\s+execute\\s+on\\s+function\\s+public\\.${fnName}\\([^)]*\\)\\s+from\\s+public\\s*,\\s*anon\\s*;`,
        "i",
      );
      expect(combinedSql, `${fnName} must revoke execute from public, anon`).toMatch(revokePattern);
    }
  });

  it("disallows SVG in the avatars bucket and enforces owner-scoped storage.objects policies", () => {
    const bucketInsert = combinedSql.match(
      /insert\s+into\s+storage\.buckets[\s\S]*?'avatars'[\s\S]*?;/i,
    );
    expect(bucketInsert, "Expected avatars storage bucket provisioning SQL").not.toBeNull();
    expect(bucketInsert![0].toLowerCase()).not.toContain("image/svg+xml");
    expect(bucketInsert![0].toLowerCase()).not.toContain("text/html");

    const avatarPolicies = [
      ...combinedSql.matchAll(
        /create\s+policy\s+"Avatars[^"]*"\s+on\s+storage\.objects[\s\S]*?;/gi,
      ),
    ];
    expect(avatarPolicies.length).toBeGreaterThanOrEqual(4);
    for (const match of avatarPolicies) {
      expect(match[0]).toMatch(/bucket_id\s*=\s*'avatars'/i);
      expect(match[0]).toMatch(
        /\(storage\.foldername\(name\)\)\[1\]\s*=\s*\(select\s+auth\.uid\(\)\)::text/i,
      );
    }

    expect(combinedSql).toMatch(
      /revoke\s+update\s*\(\s*first_name\s*,\s*avatar_url\s*,\s*age_bracket\s*,\s*interests\s*\)\s+on\s+public\.users\s+from\s+authenticated\s*;/i,
    );
    expect(combinedSql).toMatch(
      /drop\s+policy\s+if\s+exists\s+"Active users are viewable by authenticated users"\s+on\s+public\.users\s*;/i,
    );
    expect(combinedSql).toMatch(
      /create\s+policy\s+"Users can view own profile"\s+on\s+public\.users\s+for\s+select\s+to\s+authenticated\s+using\s*\(\s*\(\s*select\s+auth\.uid\(\)\s*\)\s*=\s*id\s*\)\s*;/i,
    );

    for (const constraintName of [
      "users_bio_no_phone",
      "users_alma_mater_no_phone",
      "users_first_name_no_phone",
      "households_display_label_no_phone",
    ] as const) {
      const checkExpr = extractNamedConstraintCheck(combinedSql, constraintName);
      expect(checkExpr, `${constraintName} constraint must exist`).not.toBeNull();
      expect(checkExpr, `${constraintName} must use hardened regexp_replace phone filter`).toMatch(
        /regexp_replace[\s\S]*?!~\s*'\[0-9\]\{10,\}'/i,
      );
    }
  });

  it("restricts H3 web views to service_role only (no direct anon/authenticated SELECT)", () => {
    for (const viewName of ["web_h3_density_view", "web_h3_cell_totals_view"] as const) {
      const stmtPattern = new RegExp(
        `(grant|revoke)\\s+(?:all(?:\\s+privileges)?|select)\\s+on\\s+(?:table\\s+)?(?:"?public"?\\.)?"?${viewName}"?\\s+(?:to|from)\\s+([^;]+);`,
        "gi",
      );
      const grantedRoles = new Set<string>();
      for (const { sql } of migrations) {
        for (const stmt of sql.matchAll(stmtPattern)) {
          const action = (stmt[1] ?? "").toLowerCase();
          const roles = (stmt[2] ?? "")
            .toLowerCase()
            .split(",")
            .map((r) => r.trim())
            .filter(Boolean);
          for (const role of roles) {
            if (role !== "anon" && role !== "authenticated" && role !== "public") {
              continue;
            }
            if (action === "grant") {
              grantedRoles.add(role);
            } else {
              grantedRoles.delete(role);
            }
          }
        }
      }
      expect(
        [...grantedRoles],
        `public.${viewName} must not be directly selectable by anon/authenticated/public`,
      ).toEqual([]);
    }
  });

  it("revokes EXECUTE from public, anon, authenticated on trigger-only SECURITY DEFINER functions", () => {
    for (const fnName of [
      "rls_auto_enable",
      "trg_reconcile_household_after_user_delete",
    ] as const) {
      const stmtPattern = new RegExp(
        `(grant|revoke)\\s+(?:all(?:\\s+privileges)?|execute)\\s+on\\s+function\\s+(?:"?public"?\\.)?"?${fnName}"?\\s*\\(\\)\\s+(?:to|from)\\s+([^;]+);`,
        "gi",
      );
      const allowedRoles = new Set(["public", "anon", "authenticated"]);
      for (const { sql } of migrations) {
        for (const match of sql.matchAll(stmtPattern)) {
          const action = (match[1] ?? "").toLowerCase();
          for (const rawRole of (match[2] ?? "").toLowerCase().split(",")) {
            const role = rawRole.trim();
            if (role !== "public" && role !== "anon" && role !== "authenticated") {
              continue;
            }
            if (action === "grant") {
              allowedRoles.add(role);
            } else {
              allowedRoles.delete(role);
            }
          }
        }
      }
      expect(
        [...allowedRoles],
        `${fnName} must revoke EXECUTE from public, anon, and authenticated`,
      ).toEqual([]);
    }
  });
});

const LIVE_URL = process.env.SUPABASE_TEST_URL;
const LIVE_ANON_KEY = process.env.SUPABASE_TEST_ANON_KEY;
const LIVE_JWT = process.env.SUPABASE_TEST_JWT;

describe.runIf(Boolean(LIVE_URL && LIVE_ANON_KEY && LIVE_JWT))(
  "Live Supabase RLS column-lock verification",
  () => {
    it("denies client JWT SELECT on exact_current_geog and phone_e164", async () => {
      const headers = {
        apikey: LIVE_ANON_KEY!,
        Authorization: `Bearer ${LIVE_JWT!}`,
      };

      const controlRes = await fetch(`${LIVE_URL!}/rest/v1/households?select=id&limit=1`, {
        headers,
      });
      expect(controlRes.ok).toBe(true);

      const hhRes = await fetch(
        `${LIVE_URL!}/rest/v1/households?select=exact_current_geog&limit=1`,
        {
          headers,
        },
      );
      expect(hhRes.status).toBeGreaterThanOrEqual(400);
      expect(((await hhRes.json()) as { code?: string }).code).toBe("42501");

      const userRes = await fetch(`${LIVE_URL!}/rest/v1/users?select=phone_e164&limit=1`, {
        headers,
      });
      expect(userRes.status).toBeGreaterThanOrEqual(400);
      expect(((await userRes.json()) as { code?: string }).code).toBe("42501");
    });
  },
);
