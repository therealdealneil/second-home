import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/.well-known/apple-app-site-association", "/.well-known/assetlinks.json"],
        disallow: ["/api/"],
      },
    ],
    sitemap: "https://getsecondhome.com/sitemap.xml",
  };
}
