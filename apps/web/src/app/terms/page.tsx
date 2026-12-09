import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service | Second Home",
  description: "Community guidelines and terms of service for Second Home.",
};

export default function TermsOfServicePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12 text-slate-900">
      <Link href="/" className="text-sm font-semibold text-teal-700 hover:underline">
        &larr; Back to San Antonio Map
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Terms of Service</h1>
      <p className="mt-2 text-sm text-slate-500">Last updated: December 2026</p>

      <section className="mt-8 space-y-4 text-sm leading-6 text-slate-700">
        <p>
          By creating a Second Home account, you agree to provide accurate hometown information, use
          real hardware GPS (no location spoofing), and treat fellow community members with respect.
        </p>
        <h2 className="text-lg font-semibold text-slate-900">1. Community Safety</h2>
        <p>
          Harassment, spam, unsolicited links in introductions, impersonation, or automated scraping
          are prohibited and may result in automatic quarantine or permanent suspension.
        </p>
        <h2 className="text-lg font-semibold text-slate-900">2. SMS Verification</h2>
        <p>
          By submitting your mobile number, you consent to receive a one-time SMS verification code
          (message &amp; data rates may apply). Opt-in WhatsApp match alerts can be toggled on or
          off anytime in Account &amp; Privacy.
        </p>
      </section>
    </main>
  );
}
