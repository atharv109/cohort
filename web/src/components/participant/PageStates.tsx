"use client";

export function PageLoading({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <p className="mono-s muted">{label}</p>
      <div className="sheet mt-3! h-56" />
    </div>
  );
}

export function PageError({ reset }: { reset: () => void }) {
  return (
    <section role="alert" className="print-in">
      <h1 className="text-3xl! font-semibold! tracking-tight">Something went wrong</h1>
      <p className="mt-3! muted">This page hit a problem. Your data is safe. Try again.</p>
      <button type="button" className="btn mt-6! min-h-14 w-full text-lg" onClick={reset}>Try again</button>
    </section>
  );
}
