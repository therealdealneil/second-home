"use client";

import { buildHouseholdInviteUrl, parseInviteCodeParam } from "@second-home/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { buildMobileAppLaunchUrl, parseStoreUrl, resolveAppOrigin } from "@/lib/mobileHandoff";

export function JoinHouseholdClient() {
  const searchParams = useSearchParams();
  const [currentHostname, setCurrentHostname] = useState<string | undefined>(undefined);
  const [copiedCode, setCopiedCode] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const validCode = parseInviteCodeParam(searchParams.get("code"));
  const appOrigin = resolveAppOrigin(process.env.NEXT_PUBLIC_APP_ORIGIN);
  const inviteUrl = validCode ? buildHouseholdInviteUrl(validCode, appOrigin) : null;
  const appLaunchUrl = inviteUrl ? buildMobileAppLaunchUrl(inviteUrl, currentHostname) : null;
  const iosStoreUrl = parseStoreUrl(process.env.NEXT_PUBLIC_IOS_APP_STORE_URL);
  const androidStoreUrl = parseStoreUrl(process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL);

  useEffect(() => {
    if (typeof window !== "undefined") {
      queueMicrotask(() => setCurrentHostname(window.location.hostname));
    }
  }, []);

  const handleCopyCode = async () => {
    if (!validCode) return;
    try {
      await navigator.clipboard.writeText(validCode);
      setCopiedCode(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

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

      {inviteUrl && validCode ? (
        <>
          <p className="font-body text-body-md text-light-on-surface-variant">
            Household linking happens in the Second Home mobile app so your phone&apos;s GPS
            confirms you live in Greater San Antonio.
          </p>

          <div className="flex items-center justify-between gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-low px-4 py-3">
            <div className="min-w-0">
              <p className="font-label text-label-sm text-light-on-surface-variant">Invite code</p>
              <p className="truncate font-mono text-title-md font-semibold tracking-wide text-light-on-surface">
                {validCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3.5 py-1.5 font-label text-label-sm text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                content_copy
              </span>
              <span>{copiedCode ? "Copied!" : "Copy code"}</span>
            </button>
          </div>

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

          {iosStoreUrl || androidStoreUrl ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {iosStoreUrl ? (
                <a
                  href={iosStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-low px-4 py-2.5 font-label text-label-md text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container"
                >
                  <span
                    className="material-symbols-outlined text-[18px] text-light-primary"
                    aria-hidden="true"
                  >
                    phone_iphone
                  </span>
                  <span>App Store (iOS)</span>
                </a>
              ) : null}
              {androidStoreUrl ? (
                <a
                  href={androidStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-low px-4 py-2.5 font-label text-label-md text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container"
                >
                  <span
                    className="material-symbols-outlined text-[18px] text-light-secondary"
                    aria-hidden="true"
                  >
                    android
                  </span>
                  <span>Google Play (Android)</span>
                </a>
              ) : null}
            </div>
          ) : null}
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
