import { latLngToRes7Cell } from "@second-home/shared";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/h3-density/route";
import { fetchWebH3Density } from "@/lib/h3Density";

const STONE_OAK_HEX = latLngToRes7Cell(29.6472, -98.4864);
const MEDICAL_CENTER_HEX = latLngToRes7Cell(29.5124, -98.5742);

describe("web H3 density loader & API route", () => {
  it("falls back to k-anonymous preview cells when Supabase env vars are absent", async () => {
    const result = await fetchWebH3Density({
      supabaseUrl: "",
      supabasePublishableKey: "",
    });
    expect(result.source).toBe("preview");
    expect(result.error).toBeUndefined();
    expect(result.cells.length).toBeGreaterThan(0);
    expect(result.cells.every((cell) => cell.householdCount >= 2)).toBe(true);
  });

  it("parses live Edge Function responses and enforces k-anonymity", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          cells: [
            { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 9 },
            {
              h3_index_res7: MEDICAL_CENTER_HEX,
              hometown_district: "Ahmedabad",
              household_count: 4,
            },
          ],
          count: 2,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const result = await fetchWebH3Density({
      district: "Vadodara",
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "sb_publishable_test",
      fetchImpl: mockFetch,
    });

    expect(result.source).toBe("live");
    expect(result.error).toBeUndefined();
    expect(result.cells).toHaveLength(1);
    expect(result.cells[0]?.h3Index).toBe(STONE_OAK_HEX);
    expect(result.cells[0]?.householdCount).toBe(9);
  });

  it("handles 429 rate-limit responses without leaking fake data", async () => {
    const mockFetch: typeof fetch = async () => new Response("{}", { status: 429 });

    const result = await fetchWebH3Density({
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "sb_publishable_test",
      fetchImpl: mockFetch,
    });

    expect(result.source).toBe("live");
    expect(result.rateLimited).toBe(true);
    expect(result.cells).toEqual([]);
  });

  it("rejects invalid rows (< 2 households) from malformed live payloads", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          cells: [
            { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 1 },
          ],
          count: 1,
        }),
        { status: 200 },
      );

    const result = await fetchWebH3Density({
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "sb_publishable_test",
      fetchImpl: mockFetch,
    });

    expect(result.source).toBe("live");
    expect(result.error).toBeDefined();
    expect(result.cells).toEqual([]);
  });

  it("GET /api/h3-density rejects invalid district query params with 400", async () => {
    const res = await GET(new Request("https://getsecondhome.com/api/h3-density?district=Austin"));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("invalid_district");
  });

  it("uses cell_totals on unfiltered fetches and forwards trusted visitor IP headers", async () => {
    let capturedHeaders: Record<string, string> = {};
    const mockFetch: typeof fetch = async (_input, init) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          cells: [
            { h3_index_res7: STONE_OAK_HEX, hometown_district: "Vadodara", household_count: 2 },
            { h3_index_res7: STONE_OAK_HEX, hometown_district: "Ahmedabad", household_count: 2 },
          ],
          count: 2,
          cell_totals: [{ h3_index_res7: STONE_OAK_HEX, household_count: 3 }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await fetchWebH3Density({
      clientIp: "203.0.113.55",
      proxySecret: "shared-web-secret",
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "sb_publishable_test",
      fetchImpl: mockFetch,
    });

    expect(capturedHeaders["x-secondhome-proxy-secret"]).toBe("shared-web-secret");
    expect(capturedHeaders["x-secondhome-client-ip"]).toBe("203.0.113.55");
    expect(result.cells).toHaveLength(1);
    expect(result.cells[0]?.householdCount).toBe(3);
  });
});
