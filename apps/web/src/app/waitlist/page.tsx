import type { Metadata } from "next";
import Link from "next/link";
import { MetroWaitlistForm } from "@/components/MetroWaitlistForm";

export const metadata: Metadata = {
  title: "Metro Expansion Waitlist",
  description:
    "Live outside Greater San Antonio? Vote for the next Gujarat diaspora corridor (Austin, DFW, Houston, or your city) and get notified when it opens.",
};

export default function WaitlistPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-orange-600">
            Metro Expansion Waitlist
          </p>
          <h1 className="text-xl font-bold text-slate-900">
            We&apos;re currently live in Greater San Antonio
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Tell us which city to launch next for the Gujarat diaspora and we&apos;ll let you know
            when your corridor opens.
          </p>
        </div>

        <MetroWaitlistForm />

        <Link
          href="/"
          className="block text-center text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
        >
          ← Explore San Antonio H3 neighborhood map
        </Link>
      </div>
    </main>
  );
}
