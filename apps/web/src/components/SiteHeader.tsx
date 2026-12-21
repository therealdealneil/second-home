import Link from "next/link";

type SiteHeaderProps = {
  onOpenAppModal?: () => void;
  onOpenWaitlistModal?: () => void;
};

export function SiteHeader({ onOpenAppModal, onOpenWaitlistModal }: SiteHeaderProps) {
  return (
    <header className="border-b border-light-outline-variant bg-light-surface">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-4 md:px-8">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-light-primary text-light-on-primary transition-colors duration-120 group-hover:bg-light-primary-container">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              explore
            </span>
          </span>
          <div className="flex flex-col">
            <span className="font-headline text-title-lg leading-tight text-light-on-surface">
              Second Home
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Gujarat → Greater San Antonio
            </span>
          </div>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-4">
          <Link
            href="/#map-explorer"
            className="hidden font-label text-label-md text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface sm:inline-flex"
          >
            Explore Map
          </Link>

          {onOpenWaitlistModal ? (
            <button
              type="button"
              onClick={onOpenWaitlistModal}
              className="hidden font-label text-label-md text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface md:inline-flex"
            >
              Expansion Waitlist
            </button>
          ) : (
            <Link
              href="/waitlist"
              className="hidden font-label text-label-md text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface md:inline-flex"
            >
              Expansion Waitlist
            </Link>
          )}

          {onOpenAppModal ? (
            <button
              type="button"
              onClick={onOpenAppModal}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary px-5 py-2.5 font-label text-label-lg text-light-on-primary transition-colors duration-120 ease-out hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                smartphone
              </span>
              <span>Get the Mobile App</span>
            </button>
          ) : (
            <Link
              href="/#map-explorer"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary px-5 py-2.5 font-label text-label-lg text-light-on-primary transition-colors duration-120 ease-out hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                smartphone
              </span>
              <span>Get the Mobile App</span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
