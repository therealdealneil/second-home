import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white/80">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-slate-600 sm:px-6">
        <p>Second Home · Gujarat → Greater San Antonio (Read-only preview)</p>
        <nav aria-label="Legal" className="flex items-center gap-4">
          <Link href="/privacy" className="hover:text-slate-900 hover:underline">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:text-slate-900 hover:underline">
            Terms of Service
          </Link>
        </nav>
      </div>
    </footer>
  );
}
