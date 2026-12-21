import { Suspense } from "react";
import { SiteHeader } from "@/components/SiteHeader";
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

function HomeFallback() {
  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <div className="border-b border-light-outline-variant bg-light-surface-container-low">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 py-8 md:px-8 lg:grid-cols-12 lg:py-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="h-8 w-64 animate-pulse rounded-full bg-light-surface-container-high" />
            <div className="h-24 w-full max-w-xl animate-pulse rounded-lg bg-light-surface-container-high" />
            <div className="h-14 w-full max-w-lg animate-pulse rounded-lg bg-light-surface-container" />
          </div>
          <div className="lg:col-span-5">
            <div className="aspect-[4/3] w-full animate-pulse rounded-lg bg-light-surface-container-high" />
          </div>
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-8 md:px-8 lg:grid-cols-12">
        <div className="min-h-[540px] animate-pulse rounded-lg bg-light-surface-container-high lg:col-span-8" />
        <div className="min-h-[360px] animate-pulse rounded-lg bg-light-surface-container lg:col-span-4" />
      </div>
    </div>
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
    <div className="flex flex-1 flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <Suspense fallback={<HomeFallback />}>
        <MapWorkspaceSection />
      </Suspense>
    </div>
  );
}
