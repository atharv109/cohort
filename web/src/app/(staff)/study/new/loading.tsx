export default function Loading() {
  return (
    <div className="mx-auto! max-w-[1680px] px-[var(--gutter)] pt-12" role="status">
      <p className="mono-s uppercase tracking-wider text-muted">New study</p>
      <div className="sheet mt-6! h-40 max-w-[760px]" aria-hidden="true" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
