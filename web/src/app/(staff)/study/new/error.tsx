"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto! max-w-[1680px] px-[var(--gutter)] pt-12">
      <div className="slip max-w-[560px] p-5" data-state="broken" role="alert">
        <p className="mono-s uppercase tracking-wider text-breach">Something broke</p>
        <p className="mt-2! text-[0.9375rem]">The study form could not load. Nothing was saved.</p>
        <button type="button" className="btn mt-4!" onClick={reset}>Try again</button>
      </div>
    </div>
  );
}
