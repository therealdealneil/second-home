import { MIN_HOUSEHOLDS_PER_HEX } from "@second-home/shared";
import { Suspense } from "react";
import { WebPreviewExplorer } from "@/components/WebPreviewExplorer";
import { fetchWebCommunityPins } from "@/lib/communityPins";
import { fetchWebH3Density } from "@/lib/h3Density";

async function MapWorkspaceSection() {
  const [density, communityPins] = await Promise.all([
    fetchWebH3Density(),
    fetchWebCommunityPins(),
  ]);
  return (
    <WebPreviewExplorer
      initialCells={density.cells}
      initialSource={density.source}
      initialError={density.error}
      initialCommunityPins={communityPins.pins}
      initialPinsSource={communityPins.source}
      initialPinsError={communityPins.error}
    />
  );
}

export default function HomePage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Second Home",
    url: "https://getsecondhome.com",
    applicationCategory: "SocialNetworkingApplication",
    operatingSystem: "iOS, Android, Web",
    description:
      "Read-only k-anonymous neighborhood discovery map connecting Gujarat hometowns with Greater San Antonio, TX.",
  };

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-orange-600">
            Gujarat → Greater San Antonio
          </p>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            See neighbors from your Gujarat hometown in San Antonio
          </h1>
        </div>

        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Privacy-protected: ≥ {MIN_HOUSEHOLDS_PER_HEX} households per hex
        </div>
      </header>

      <Suspense
        fallback={
          <div className="grid flex-1 gap-4 lg:grid-cols-[1fr_340px]">
            <div className="min-h-[460px] animate-pulse rounded-2xl bg-slate-200 lg:min-h-[600px]" />
            <div className="min-h-[260px] animate-pulse rounded-2xl bg-slate-200" />
          </div>
        }
      >
        <MapWorkspaceSection />
      </Suspense>
    </main>
  );
}
