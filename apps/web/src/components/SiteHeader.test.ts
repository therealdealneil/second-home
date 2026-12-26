import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SecondHomeLogo } from "./SecondHomeLogo";
import { SiteHeader } from "./SiteHeader";

describe("SiteHeader and SecondHomeLogo", () => {
  it("renders the Second Home logo image", () => {
    const html = renderToStaticMarkup(createElement(SecondHomeLogo));

    expect(html).toContain("<img");
    expect(html).toContain('src="/images/second-home-logo.png"');
    expect(html).toContain('alt="Second Home logo"');
  });

  it("renders the Stitch navbar brand title, subtitle, and primary links", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader));

    expect(html).toContain("<header");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('alt=""');
    expect(html).toContain("Second <em");
    expect(html).toContain(">Home</em>");
    expect(html).toContain("Gujarat → Greater San Antonio");
    expect(html).toContain('href="/#map-explorer"');
    expect(html).toContain('href="/waitlist"');
    expect(html).toContain("Get the App");
  });

  it("marks Expansion Waitlist as current page when activePath is waitlist", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader, { activePath: "waitlist" }));

    expect(html).toContain('aria-current="page"');
  });
});
