import type { Metadata } from "next";
import Link from "next/link";
import { MetroWaitlistForm } from "@/components/MetroWaitlistForm";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "Metro Expansion Waitlist",
  description:
    "Live outside Greater San Antonio? Vote for the next Gujarat diaspora corridor (Austin, DFW, Houston, or your city) and get notified when it opens.",
};

export default function WaitlistPage() {
  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader activePath="waitlist" />
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-lg space-y-5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-6 md:p-8">
          <div className="space-y-1.5">
            <p className="font-label text-label-sm uppercase tracking-wider text-light-primary">
              Metro Expansion Waitlist
            </p>
            <h1 className="font-headline text-headline-md text-light-on-surface">
              We&apos;re currently live in Greater San Antonio
            </h1>
            <p className="font-body text-body-md leading-relaxed text-light-on-surface-variant">
              Tell us which city to launch next for the Gujarat diaspora and we&apos;ll let you know
              when your corridor opens.
            </p>
          </div>

          <MetroWaitlistForm />

          <Link
            href="/"
            className="inline-flex w-full items-center justify-center gap-1 font-label text-label-md text-light-primary hover:underline"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to San Antonio neighborhood map</span>
          </Link>
        </div>
      </main>
    </div>
  );
}
