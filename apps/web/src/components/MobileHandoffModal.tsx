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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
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
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-orange-600">
              Continue on Mobile
            </p>
            <h2 id={titleId} className="text-lg font-bold text-slate-900">
              Claim your pin in Second Home
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close mobile handoff dialog"
            className="rounded-lg px-2 py-1 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            ✕
          </button>
        </div>

        <div className="rounded-xl bg-orange-50 px-3.5 py-2.5 text-xs text-orange-950">
          {selectedOrigin ? (
            <>
              Pre-loaded hometown:{" "}
              <span className="font-semibold">{selectedOrigin.displayName}</span>
            </>
          ) : (
            "You can pick your Gujarat hometown right after opening the app."
          )}
        </div>

        {isMobile ? (
          <div className="space-y-3">
            <a
              href={appLaunchUrl}
              className="block w-full rounded-xl bg-orange-600 px-4 py-3 text-center text-sm font-semibold text-white shadow-sm hover:bg-orange-700"
            >
              Open in Second Home App
            </a>
            <button
              type="button"
              onClick={() => setShowQrOnMobile((prev) => !prev)}
              className="w-full text-center text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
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
          <div className="flex flex-col items-center gap-3 py-1">
            <QrCodeSvg
              value={handoffUrl}
              size={200}
              label={`QR code for ${selectedOrigin?.displayName ?? "Second Home"}`}
            />
            <p className="text-center text-xs text-slate-600">
              Scan with your iPhone or Android camera to launch the app with your hometown
              pre-selected.
            </p>
            <a
              href={appLaunchUrl}
              className="block w-full rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-center text-xs font-semibold text-orange-800 hover:bg-orange-100"
            >
              Open in Second Home App
            </a>
          </div>
        )}

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700">
            {handoffUrl}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
          >
            {copied ? "Copied!" : "Copy"}
          </button>
        </div>

        {iosStoreUrl || androidStoreUrl ? (
          <div className="flex flex-wrap gap-2">
            {iosStoreUrl ? (
              <a
                href={iosStoreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-center text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                App Store (iOS)
              </a>
            ) : null}
            {androidStoreUrl ? (
              <a
                href={androidStoreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-center text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Google Play (Android)
              </a>
            ) : null}
          </div>
        ) : (
          <p className="text-center text-xs text-slate-500">
            iOS &amp; Android store links coming soon. Universal Links open the installed app
            directly.
          </p>
        )}

        <p className="text-[11px] leading-relaxed text-slate-500">
          Why mobile-only? Registration requires hardware GPS + device attestation (App Attest /
          Play Integrity) so desktop bots cannot spoof San Antonio neighborhoods.
        </p>
      </div>
    </div>
  );
}
