import { describe, expect, it } from "vitest";
import { GET as getCommunityPinsRoute } from "@/app/api/community-pins/route";
import { fetchWebCommunityPins } from "./communityPins";

describe("fetchWebCommunityPins", () => {
  it("returns static preview spots when Supabase env vars are unconfigured", async () => {
    const res = await fetchWebCommunityPins({
      supabaseUrl: "",
      supabasePublishableKey: "",
    });
    expect(res.source).toBe("preview");
    expect(res.pins.length).toBeGreaterThanOrEqual(5);

    const filtered = await fetchWebCommunityPins({
      category: "temple",
      supabaseUrl: "",
      supabasePublishableKey: "",
    });
    expect(filtered.pins.every((pin) => pin.category === "temple")).toBe(true);
  });

  it("parses live community pins and forwards proxy IP headers", async () => {
    let forwardedHeaders: HeadersInit | undefined;
    const res = await fetchWebCommunityPins({
      category: "grocery",
      clientIp: "203.0.113.42",
      proxySecret: "secret-123",
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "anon-key",
      fetchImpl: async (_url, init) => {
        forwardedHeaders = init?.headers;
        return new Response(
          JSON.stringify({
            pins: [
              {
                id: "20000000-0000-4000-8000-000000000001",
                name: "Wurzbach Indian Grocery",
                category: "grocery",
                neighborhood_name: "Medical Center",
                address_line: "8420 Wurzbach Rd",
                notes: "Fresh methi and weekend khaman-dhokla trays.",
                lat: 29.5142,
                lng: -98.5731,
                endorsement_count: 19,
                created_at: "2026-12-10T10:00:00.000Z",
              },
            ],
            count: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    expect(res.source).toBe("live");
    expect(res.pins).toHaveLength(1);
    expect(res.pins[0]?.name).toBe("Wurzbach Indian Grocery");
    expect((forwardedHeaders as Record<string, string>)["x-secondhome-client-ip"]).toBe(
      "203.0.113.42",
    );
  });

  it("does not fall back to preview spots on 429 rate limit", async () => {
    const res = await fetchWebCommunityPins({
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "anon-key",
      fetchImpl: async () => new Response("{}", { status: 429 }),
    });
    expect(res.rateLimited).toBe(true);
    expect(res.pins).toEqual([]);
  });

  it("GET /api/community-pins returns 400 for invalid category", async () => {
    const response = await getCommunityPinsRoute(
      new Request("https://getsecondhome.com/api/community-pins?category=invalid"),
    );
    expect(response.status).toBe(400);
  });
});
