"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, patchAssumption, type Assumption } from "@/lib/api";
import { AssumptionRow, type RowPatch, type RowSave } from "./AssumptionRow";

const IDLE: RowSave = { pending: 0, state: "idle" };

export function ReviewStep({ studyId, items, setItems, onBack }: {
  studyId: string; items: Assumption[]; setItems: React.Dispatch<React.SetStateAction<Assumption[]>>; onBack: () => void;
}) {
  const router = useRouter();
  const [saves, setSaves] = useState<Record<string, RowSave>>({});
  const [going, setGoing] = useState(false);

  const bump = (id: string, f: (s: RowSave) => RowSave) => setSaves((m) => ({ ...m, [id]: f(m[id] ?? IDLE) }));
  const merge = (id: string, p: RowPatch) =>
    setItems((list) => list.map((a) => (a.id === id ? { ...a, ...p } : a)));

  function apply(id: string, patch: RowPatch, revert?: RowPatch) {
    merge(id, patch);
    bump(id, (s) => ({ ...s, pending: s.pending + 1 }));
    patchAssumption(id, patch).then(
      () => bump(id, (s) => {
        const pending = s.pending - 1;
        // an earlier failure on a different field stays visible until that field saves
        const stillFailed = s.state === "error" && !(s.keys ?? []).every((k) => k in patch);
        return stillFailed ? { ...s, pending } : { pending, state: "saved" };
      }),
      (err: unknown) => {
        if (revert) merge(id, revert);
        const msg = err instanceof ApiError ? err.detail : "no connection";
        bump(id, (s) => ({ pending: s.pending - 1, state: "error", msg, keys: Object.keys(patch), retry: () => apply(id, patch, revert) }));
      },
    );
  }

  const approved = items.filter((a) => a.status === "approved").length;
  const rejected = items.filter((a) => a.status === "rejected").length;
  const saving = Object.values(saves).some((s) => s.pending > 0);
  const failed = Object.values(saves).filter((s) => s.pending === 0 && s.state === "error").length;

  const bulk = (target: "approved" | "rejected") => () =>
    items.forEach((a) => { if (a.status !== target) apply(a.id, { status: target }, { status: a.status }); });

  if (items.length === 0) {
    return (
      <div className="sheet p-5 sm:p-6">
        <p className="text-[0.9375rem] font-medium">No assumptions were found in that protocol.</p>
        <p className="muted mt-1.5! text-[0.9375rem]">Add the methods and sample size sections, or try the sample protocol.</p>
        <button type="button" className="btn mt-4!" onClick={onBack}>Back to protocol</button>
      </div>
    );
  }

  return (
    <div>
      <p className="muted max-w-[68ch] text-[0.9375rem]">
        Each row is something your study takes for granted. Edit the sentence or its thresholds, then approve what you want watched.
        The check type is chosen from the protocol and cannot be changed here.
      </p>

      <div className="mt-5! md:sheet md:overflow-clip">
        <table className="block w-full border-collapse text-left md:table md:table-fixed">
          <caption className="sr-only">Proposed assumptions for review</caption>
          <colgroup className="max-md:hidden">
            <col className="w-[30%]" /><col className="w-[22%]" /><col className="w-[19%]" /><col className="w-[16%]" /><col className="w-[13%]" />
          </colgroup>
          <thead className="max-md:sr-only md:table-header-group">
            <tr className="border-b border-line">
              {["Assumption", "Source in the protocol", "Check", "Thresholds", "Decision"].map((h, i) => (
                <th key={h} scope="col" className={`mono-s px-3 py-3 font-normal uppercase tracking-wider text-muted ${i === 0 ? "md:pl-4" : ""} ${i === 4 ? "md:pr-4" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {items.map((a, i) => (
              <AssumptionRow
                key={a.id} item={a} index={i} save={saves[a.id] ?? IDLE}
                onPatch={(patch, revert) => apply(a.id, patch, revert)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="slip md:sticky bottom-3 z-10 mt-5! p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div>
            <p className="mono text-[1.0625rem]" role="status" aria-live="polite">
              {approved} approved of {items.length}
              {rejected > 0 && <span className="muted text-[0.8125rem]"> &middot; {rejected} rejected</span>}
            </p>
            {failed > 0 && <p className="mt-0.5! text-[0.8125rem] font-medium text-breach">{failed} {failed === 1 ? "change was" : "changes were"} not saved. Use Retry on the row.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn--ghost" onClick={bulk("approved")} disabled={approved === items.length}>Approve all</button>
            <button type="button" className="btn btn--ghost" onClick={bulk("rejected")} disabled={rejected === items.length}>Reject all</button>
          </div>
        </div>
        <div className="mt-4! flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line pt-4">
          <button
            type="button" className="btn" disabled={approved === 0 || saving || going} aria-busy={going}
            onClick={() => { setGoing(true); router.push(`/dashboard/${studyId}`); }}
          >
            {going ? "Opening the dashboard" : "Start monitoring"} <span className="arrow" aria-hidden="true">&rarr;</span>
          </button>
          <p className="muted max-w-[52ch] text-[0.8125rem]">
            Approved assumptions become live checks that run every 5 seconds.
            {approved === 0 ? " Approve at least one to start." : saving ? " Saving your changes first." : ""}
          </p>
        </div>
      </div>
    </div>
  );
}
