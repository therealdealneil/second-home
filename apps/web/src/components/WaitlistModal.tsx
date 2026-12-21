"use client";

import { useEffect, useId, useRef } from "react";
import { MetroWaitlistForm } from "./MetroWaitlistForm";

type WaitlistModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

export function WaitlistModal({ isOpen, onClose }: WaitlistModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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
        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg space-y-5 overflow-y-auto rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-6 md:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="font-label text-label-sm uppercase tracking-wider text-light-primary">
              Metro Expansion Waitlist
            </p>
            <h2 id={titleId} className="font-headline text-headline-md text-light-on-surface">
              We&apos;re currently live in Greater San Antonio
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close waitlist modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-light-outline-variant bg-light-surface-container-low text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <p className="font-body text-body-md text-light-on-surface-variant">
          Tell us which city to launch next for the Gujarat diaspora and we&apos;ll let you know as
          soon as your neighborhood opens.
        </p>

        <MetroWaitlistForm />

        <div className="border-t border-light-outline-variant pt-3 text-center">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1 font-label text-label-md text-light-primary hover:underline"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to San Antonio neighborhood map</span>
          </button>
        </div>
      </div>
    </div>
  );
}
