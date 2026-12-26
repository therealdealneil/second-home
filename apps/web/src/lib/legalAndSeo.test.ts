import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import sitemap from "@/app/sitemap";
import { metadata as termsMetadata } from "@/app/terms/page";
import { SiteFooter } from "@/components/SiteFooter";

describe("web legal and SEO metadata", () => {
  it("includes home, waitlist, privacy, and terms routes in sitemap without duplicates", () => {
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);

    expect(urls).toContain("https://getsecondhome.com/");
    expect(urls).toContain("https://getsecondhome.com/waitlist");
    expect(urls).toContain("https://getsecondhome.com/privacy");
    expect(urls).toContain("https://getsecondhome.com/terms");
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("avoids duplicating the layout title suffix on legal pages", () => {
    expect(privacyMetadata.title).toBe("Privacy Policy");
    expect(termsMetadata.title).toBe("Terms of Service");
    expect(String(privacyMetadata.title)).not.toContain("| Second Home");
    expect(String(termsMetadata.title)).not.toContain("| Second Home");
  });

  it("renders legal navigation links in SiteFooter", () => {
    const html = renderToStaticMarkup(createElement(SiteFooter));

    expect(html).toContain("<footer");
    expect(html).toContain('aria-label="Footer links"');
    expect(html).toContain('href="/waitlist"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
  });
});
