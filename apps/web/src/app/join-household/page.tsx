"use client";

import { buildHouseholdInviteUrl, parseInviteCodeParam } from "@second-home/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { buildMobileAppLaunchUrl, resolveAppOrigin } from "@/lib/mobileHandoff";

function JoinHouseholdHandoffContent() {
  const searchParams = useSearchParams();
  const [currentHostname, setCurrentHostname] = useState<string | undefined>(undefined);
  const validCode = parseInviteCodeParam(searchParams.get("code"));
  const appOrigin = resolveAppOrigin(process.env.NEXT_PUBLIC_APP_ORIGIN);
  const inviteUrl = validCode ? buildHouseholdInviteUrl(validCode, appOrigin) : null;
  const appLaunchUrl = inviteUrl ? buildMobileAppLaunchUrl(inviteUrl, currentHostname) : null;

  useEffect(() => {
    if (typeof window !== "undefined") {
      queueMicrotask(() => setCurrentHostname(window.location.hostname));
    }
  }, []);

  return (
    <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-orange-600">
          Household Invite
        </p>
        <h1 className="text-xl font-bold text-slate-900">
          Join your family&apos;s Second Home pin
        </h1>
      </div>

      {inviteUrl ? (
        <>
          <p className="text-sm text-slate-600">
            Household linking happens in the Second Home mobile app so your phone&apos;s hardware
            GPS confirms you live in Greater San Antonio.
          </p>

          <div className="flex justify-center py-2">
            <QrCodeSvg value={inviteUrl} size={200} label="QR code to join household on mobile" />
          </div>

          <a
            href={appLaunchUrl ?? inviteUrl}
            className="block w-full rounded-xl bg-orange-600 px-4 py-3 text-center text-sm font-semibold text-white shadow-sm hover:bg-orange-700"
          >
            Open Invite in Mobile App
          </a>
        </>
      ) : (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This household invite link is missing or invalid. Ask your family member to share their
          invite link from the mobile app again.
        </p>
      )}

      <Link
        href="/"
        className="block text-center text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
      >
        ← Explore San Antonio H3 neighborhood map
      </Link>
    </div>
  );
}

export default function JoinHouseholdPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Suspense
        fallback={<div className="h-96 w-full max-w-md animate-pulse rounded-2xl bg-slate-200" />}
      >
        <JoinHouseholdHandoffContent />
      </Suspense>
    </main>
  );
}
