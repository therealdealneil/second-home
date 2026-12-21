"use client";

import { buildHouseholdInviteUrl, parseInviteCodeParam } from "@second-home/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { SiteHeader } from "@/components/SiteHeader";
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
    <div className="w-full max-w-lg space-y-5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-6 md:p-8">
      <div className="space-y-1">
        <p className="font-label text-label-sm uppercase tracking-wider text-light-primary">
          Household Invite
        </p>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          Join your family&apos;s Second Home pin
        </h1>
      </div>

      {inviteUrl ? (
        <>
          <p className="font-body text-body-md text-light-on-surface-variant">
            Household linking happens in the Second Home mobile app so your phone&apos;s hardware
            GPS confirms you live in Greater San Antonio.
          </p>

          <div className="flex justify-center rounded-lg border border-light-outline-variant bg-light-surface-container-low p-4">
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-2">
              <QrCodeSvg value={inviteUrl} size={192} label="QR code to join household on mobile" />
            </div>
          </div>

          <a
            href={appLaunchUrl ?? inviteUrl}
            className="block w-full rounded-full bg-light-primary px-6 py-3 text-center font-label text-label-lg text-light-on-primary transition-colors duration-120 hover:bg-light-primary-container"
          >
            Open Invite in Mobile App
          </a>
        </>
      ) : (
        <p className="rounded-md border border-light-error/30 bg-light-error-container p-4 font-body text-body-sm text-light-on-error-container">
          This household invite link is missing or invalid. Ask your family member to share their
          invite link from the mobile app again.
        </p>
      )}

      <Link
        href="/"
        className="inline-flex w-full items-center justify-center gap-1 font-label text-label-md text-light-primary hover:underline"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          arrow_back
        </span>
        <span>Explore San Antonio neighborhood map</span>
      </Link>
    </div>
  );
}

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
          <JoinHouseholdHandoffContent />
        </Suspense>
      </main>
    </div>
  );
}
