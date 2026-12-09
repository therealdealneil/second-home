import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy | Second Home",
  description:
    "How Second Home protects your exact coordinates, phone number, and household privacy.",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12 text-slate-900">
      <Link href="/" className="text-sm font-semibold text-teal-700 hover:underline">
        &larr; Back to San Antonio Map
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Privacy Policy</h1>
      <p className="mt-2 text-sm text-slate-500">Last updated: December 2026</p>

      <section className="mt-8 space-y-4 text-sm leading-6 text-slate-700">
        <p>
          Second Home connects Gujarati individuals and families in Greater San Antonio, TX with
          neighbors from their hometowns in Gujarat, India while keeping exact home addresses and
          phone numbers strictly private.
        </p>
        <h2 className="text-lg font-semibold text-slate-900">1. Location Privacy</h2>
        <p>
          When you confirm your San Antonio neighborhood on mobile, your hardware GPS fix is used
          once to verify presence in Greater San Antonio and compute a static 0.5–1.5 mile fuzzed
          public pin. Your exact coordinates are stored behind strict database Row-Level Security
          and are never exposed to other users or the web map.
        </p>
        <h2 className="text-lg font-semibold text-slate-900">2. Phone Numbers &amp; WhatsApp</h2>
        <p>
          Your phone number is verified via one-time SMS code to prevent spam and enable WhatsApp
          handoffs. It is never displayed on your profile and is released only via a{" "}
          <code>wa.me</code> link after you and another neighbor mutually accept an introduction.
        </p>
        <h2 className="text-lg font-semibold text-slate-900">3. Account Deletion</h2>
        <p>
          You can permanently delete your account, connections, and household pin anytime inside the
          mobile app under Account &amp; Privacy &rarr; Delete Account.
        </p>
      </section>
    </main>
  );
}
