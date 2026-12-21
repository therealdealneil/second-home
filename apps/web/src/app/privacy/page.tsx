import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Second Home protects your exact coordinates, phone number, and household privacy.",
};

export default function PrivacyPolicyPage() {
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
          Privacy Policy
        </h1>
        <p className="mt-2 font-body text-body-sm text-light-on-surface-variant">
          Last updated: December 2026
        </p>

        <section className="mt-8 space-y-4 font-body text-body-md leading-relaxed text-light-on-surface-variant">
          <p>
            Second Home connects Gujarati individuals and families in Greater San Antonio, TX with
            neighbors from their hometowns in Gujarat, India while keeping exact home addresses and
            phone numbers strictly private.
          </p>
          <h2 className="font-headline text-headline-md text-light-on-surface">
            1. Location Privacy
          </h2>
          <p>
            When you confirm your San Antonio neighborhood on mobile, your hardware GPS fix is used
            once to verify presence in Greater San Antonio and compute a static 0.5–1.5 mile fuzzed
            public pin. Your exact coordinates are stored behind strict database Row-Level Security
            and are never exposed to other users or the web map.
          </p>
          <h2 className="font-headline text-headline-md text-light-on-surface">
            2. Phone Numbers &amp; WhatsApp
          </h2>
          <p>
            Your phone number is verified via one-time SMS code to prevent spam and enable WhatsApp
            handoffs. It is never displayed on your profile and is released only via a{" "}
            <code className="font-mono text-mono-md text-light-primary">wa.me</code> link after you
            and another neighbor mutually accept an introduction.
          </p>
          <h2 className="font-headline text-headline-md text-light-on-surface">
            3. Account Deletion
          </h2>
          <p>
            You can permanently delete your account, connections, and household pin anytime inside
            the mobile app under Account &amp; Privacy &rarr; Delete Account.
          </p>
        </section>
      </main>
    </div>
  );
}
