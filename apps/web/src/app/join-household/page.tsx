import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { JoinHouseholdClient } from "./JoinHouseholdClient";

export const metadata: Metadata = {
  title: "Join Household",
  description: "Join your family's shared household pin on Second Home.",
};

export default function JoinHouseholdPage() {
  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <main className="flex flex-1 items-center justify-center p-6">
        <Suspense
          fallback={
            <div className="h-96 w-full max-w-lg animate-pulse rounded-lg bg-light-surface-container-high" />
          }
        >
          <JoinHouseholdClient />
        </Suspense>
      </main>
    </div>
  );
}
