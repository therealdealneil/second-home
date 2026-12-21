import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-light-outline-variant bg-light-surface-container-low">
      <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 sm:flex-row md:px-8">
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Second Home · Gujarat → Greater San Antonio (Read-only preview)
        </p>
        <nav aria-label="Legal" className="flex items-center gap-6">
          <Link
            href="/privacy"
            className="font-body text-body-sm text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface hover:underline"
          >
            Privacy Policy
          </Link>
          <Link
            href="/terms"
            className="font-body text-body-sm text-light-on-surface-variant transition-colors duration-120 hover:text-light-on-surface hover:underline"
          >
            Terms of Service
          </Link>
        </nav>
      </div>
    </footer>
  );
}
