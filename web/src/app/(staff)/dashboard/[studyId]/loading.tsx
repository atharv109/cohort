export default function Loading() {
  return (
    <div className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-5" role="status">
      <div className="sheet h-[150px]" />
      <div className="mt-5! grid gap-5 xl:grid-cols-12">
        <div className="sheet h-[300px] xl:col-span-8" />
        <div className="sheet h-[300px] xl:col-span-4" />
      </div>
      <p className="sr-only">Loading the dashboard</p>
    </div>
  );
}
