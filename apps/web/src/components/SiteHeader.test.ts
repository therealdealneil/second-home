import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SecondHomeLogo } from "./SecondHomeLogo";
import { SiteHeader } from "./SiteHeader";

describe("SiteHeader and SecondHomeLogo", () => {
  it("renders the Second Home SVG logo", () => {
    const html = renderToStaticMarkup(createElement(SecondHomeLogo));

    expect(html).toContain("<svg");
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Second Home logo"');
    expect(html).toContain("#973311");
    expect(html).toContain("#32685A");
  });

  it("renders the Stitch navbar brand title, subtitle, and primary links", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader));

    expect(html).toContain("<header");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('aria-label="Second Home logo"');
    expect(html).toContain("Second <em");
    expect(html).toContain(">Home</em>");
    expect(html).toContain("Gujarat → Greater San Antonio");
    expect(html).toContain('href="/#map-explorer"');
    expect(html).toContain('href="/waitlist"');
    expect(html).toContain("Get the Mobile App");
  });
});
