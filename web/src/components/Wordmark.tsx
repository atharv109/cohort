import Link from "next/link";

/** The mark: a pen trace that holds a line, spikes once, and holds again. */
export function TraceGlyph({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="28" height="16" viewBox="0 0 28 16" fill="none" aria-hidden="true">
      <path d="M0 9h8l3-7 4 13 3-6h10" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="square" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`wm inline-flex min-h-11 items-center gap-2 font-semibold tracking-tight ${className}`} aria-label="Cohort, home">
      <TraceGlyph />
      <span>Cohort</span>
    </Link>
  );
}
