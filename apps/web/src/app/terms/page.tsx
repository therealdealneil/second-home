import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Community guidelines and terms of service for Second Home.",
};

export default function TermsOfServicePage() {
  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-12 text-light-on-surface">
        <Link
          href="/"
          className="inline-flex items-center gap-1 font-label text-label-md text-light-secondary hover:underline"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_back
          </span>
          <span>Back to San Antonio Map</span>
        </Link>
        <h1 className="mt-4 font-headline text-headline-lg text-light-on-surface">
          Terms of Service
        </h1>
        <p className="mt-2 font-body text-body-sm text-light-on-surface-variant">
          Last updated: December 2026
        </p>

        <section className="mt-8 space-y-4 font-body text-body-md leading-relaxed text-light-on-surface-variant">
          <p>
            By creating a Second Home account, you agree to provide accurate hometown information,
            use real hardware GPS (no location spoofing), and treat fellow community members with
            respect.
          </p>
          <h2 className="font-headline text-headline-md text-light-on-surface">
            1. Community Safety
          </h2>
          <p>
            Harassment, spam, unsolicited links in introductions, impersonation, or automated
            scraping are prohibited and may result in automatic quarantine or permanent suspension.
          </p>
          <h2 className="font-headline text-headline-md text-light-on-surface">
            2. SMS Verification
          </h2>
          <p>
            By submitting your mobile number, you consent to receive a one-time SMS verification
            code (message &amp; data rates may apply). Opt-in WhatsApp match alerts can be toggled
            on or off anytime in Account &amp; Privacy.
          </p>
        </section>
      </main>
    </div>
  );
}
