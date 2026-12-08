"use client";

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-12" aria-labelledby="err-h">
      <div className="slip p-6 sm:p-10" data-state="broken">
        <h1 id="err-h" className="text-[length:var(--t-l)]! font-semibold! leading-tight tracking-tight">The dashboard stopped drawing</h1>
        <p className="mt-3! max-w-[56ch] muted">Something went wrong on this page. Your study data is untouched. Try again, and reload if it keeps happening.</p>
        <button type="button" className="btn mt-6!" onClick={reset}>Try again</button>
      </div>
    </section>
  );
}
