"use client";

import Link from "next/link";
import { useState } from "react";
import { MobileHandoffModal } from "./MobileHandoffModal";
import { SecondHomeLogo } from "./SecondHomeLogo";

type SiteHeaderProps = {
  onOpenAppModal?: () => void;
  onOpenWaitlistModal?: () => void;
  activePath?: "waitlist";
};

export function SiteHeader({ onOpenAppModal, onOpenWaitlistModal, activePath }: SiteHeaderProps) {
  const [isFallbackModalOpen, setIsFallbackModalOpen] = useState(false);

  const handleOpenAppModal = () => {
    if (onOpenAppModal) {
      onOpenAppModal();
      return;
    }
    setIsFallbackModalOpen(true);
  };

  return (
    <>
      <header className="border-b border-light-outline-variant bg-light-surface">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 md:px-8 md:py-4">
          <Link href="/" className="group flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center md:h-11 md:w-11">
              <SecondHomeLogo className="h-10 w-10 md:h-11 md:w-11" decorative />
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="whitespace-nowrap font-headline text-headline-md leading-none tracking-tight text-light-on-surface">
                Second <em className="font-semibold italic text-light-primary">Home</em>
              </span>
              <span className="hidden truncate pt-0.5 font-body text-body-sm text-light-on-surface-variant sm:block">
                Gujarat → Greater San Antonio
              </span>
            </div>
          </Link>

          <nav aria-label="Primary navigation" className="flex shrink-0 items-center gap-4">
            <Link
              href="/#map-explorer"
              className="hidden whitespace-nowrap font-label text-label-md text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface sm:inline-flex"
            >
              Explore Map
            </Link>

            {onOpenWaitlistModal ? (
              <button
                type="button"
                onClick={onOpenWaitlistModal}
                className="hidden whitespace-nowrap font-label text-label-md text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface md:inline-flex"
              >
                Expansion Waitlist
              </button>
            ) : (
              <Link
                href="/waitlist"
                aria-current={activePath === "waitlist" ? "page" : undefined}
                className={`hidden whitespace-nowrap font-label text-label-md transition-colors duration-120 md:inline-flex ${
                  activePath === "waitlist"
                    ? "text-light-primary underline underline-offset-4"
                    : "text-light-on-surface-variant hover:text-light-on-surface"
                }`}
              >
                Expansion Waitlist
              </Link>
            )}

            <button
              type="button"
              onClick={handleOpenAppModal}
              className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-light-primary px-4 py-2 font-label text-label-md text-light-on-primary transition-colors duration-120 ease-out hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary sm:px-5 sm:py-2.5 sm:text-label-lg"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                smartphone
              </span>
              <span>Get the App</span>
            </button>
          </nav>
        </div>
      </header>

      {!onOpenAppModal ? (
        <MobileHandoffModal
          isOpen={isFallbackModalOpen}
          onClose={() => setIsFallbackModalOpen(false)}
          selectedOrigin={null}
        />
      ) : null}
    </>
  );
}
