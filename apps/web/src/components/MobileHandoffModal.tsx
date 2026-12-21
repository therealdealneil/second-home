"use client";

import type { GujaratLocation } from "@second-home/shared";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  buildMobileAppLaunchUrl,
  buildWebMobileHandoffUrl,
  detectMobilePlatform,
  parseStoreUrl,
  type MobilePlatform,
} from "@/lib/mobileHandoff";
import { QrCodeSvg } from "./QrCodeSvg";

type MobileHandoffModalProps = {
  isOpen: boolean;
  onClose: () => void;
  selectedOrigin: GujaratLocation | null;
};

export function MobileHandoffModal({ isOpen, onClose, selectedOrigin }: MobileHandoffModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const [platform, setPlatform] = useState<MobilePlatform>("desktop");
  const [currentHostname, setCurrentHostname] = useState<string | undefined>(undefined);
  const [showQrOnMobile, setShowQrOnMobile] = useState(false);

  const handoffUrl = useMemo(
    () => buildWebMobileHandoffUrl(selectedOrigin?.id ?? null, process.env.NEXT_PUBLIC_APP_ORIGIN),
    [selectedOrigin],
  );
  const appLaunchUrl = useMemo(
    () => buildMobileAppLaunchUrl(handoffUrl, currentHostname),
    [currentHostname, handoffUrl],
  );

  const iosStoreUrl = parseStoreUrl(process.env.NEXT_PUBLIC_IOS_APP_STORE_URL);
  const androidStoreUrl = parseStoreUrl(process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      queueMicrotask(() => setPlatform(detectMobilePlatform(navigator.userAgent)));
    }
    if (typeof window !== "undefined") {
      queueMicrotask(() => setCurrentHostname(window.location.hostname));
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) {
        return;
      }
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(handoffUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const isMobile = platform === "ios" || platform === "android";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-light-on-surface/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg space-y-4 overflow-y-auto rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-6 md:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="font-label text-label-sm uppercase tracking-wider text-light-primary">
              Continue on Mobile
            </p>
            <h2 id={titleId} className="font-headline text-headline-md text-light-on-surface">
              Claim your pin in Second Home
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close mobile handoff dialog"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-light-outline-variant bg-light-surface-container-low text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low px-4 py-3 font-body text-body-sm text-light-on-surface">
          {selectedOrigin ? (
            <>
              Pre-loaded hometown:{" "}
              <span className="font-semibold text-light-primary">{selectedOrigin.displayName}</span>
            </>
          ) : (
            "You can pick your Gujarat hometown right after opening the app."
          )}
        </div>

        {isMobile ? (
          <div className="space-y-3">
            <a
              href={appLaunchUrl}
              className="block w-full rounded-full bg-light-primary px-6 py-3 text-center font-label text-label-lg text-light-on-primary transition-colors duration-120 hover:bg-light-primary-container"
            >
              Open in Second Home App
            </a>
            <button
              type="button"
              onClick={() => setShowQrOnMobile((prev) => !prev)}
              className="w-full text-center font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface hover:underline"
            >
              {showQrOnMobile ? "Hide QR code" : "Show QR code to share"}
            </button>
            {showQrOnMobile ? (
              <div className="flex justify-center pt-1">
                <QrCodeSvg value={handoffUrl} size={184} />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-light-outline-variant bg-light-surface-container-low p-4 text-center">
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-2">
              <QrCodeSvg
                value={handoffUrl}
                size={180}
                label={`QR code for ${selectedOrigin?.displayName ?? "Second Home"}`}
              />
            </div>
            <p className="max-w-sm font-body text-body-sm text-light-on-surface-variant">
              Scan with your iPhone or Android camera to launch the app with your hometown
              pre-selected.
            </p>
            <a
              href={appLaunchUrl}
              className="block w-full rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2 text-center font-label text-label-md text-light-primary transition-colors duration-120 hover:bg-light-surface-container"
            >
              Open in Second Home App
            </a>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-low px-4 py-1.5">
          <span className="min-w-0 flex-1 truncate font-mono text-mono-md text-light-on-surface">
            {handoffUrl}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-light-primary px-4 py-1.5 font-label text-label-md text-light-on-primary transition-colors duration-120 hover:bg-light-primary-container"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              content_copy
            </span>
            <span>{copied ? "Copied!" : "Copy"}</span>
          </button>
        </div>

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
        ) : (
          <p className="text-center font-body text-body-sm text-light-on-surface-variant">
            iOS &amp; Android store links coming soon. Universal Links open the installed app
            directly.
          </p>
        )}

        <div className="flex items-start gap-2 border-t border-light-outline-variant pt-3">
          <span
            className="material-symbols-outlined mt-0.5 shrink-0 text-[18px] text-light-secondary"
            aria-hidden="true"
          >
            verified_user
          </span>
          <p className="font-body text-body-sm leading-relaxed text-light-on-surface-variant">
            Why mobile-only? Registration requires hardware GPS + device attestation (App Attest /
            Play Integrity) so desktop bots cannot spoof San Antonio neighborhoods.
          </p>
        </div>
      </div>
    </div>
  );
}
