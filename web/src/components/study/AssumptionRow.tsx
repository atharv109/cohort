"use client";

import { useState } from "react";
import type { Assumption, AssumptionStatus } from "@/lib/api";
import { PARAM_LABEL, checkInfo } from "./checkTypes";

export interface RowSave { pending: number; state: "idle" | "saved" | "error"; msg?: string; keys?: string[]; retry?: () => void }
export type RowPatch = { status?: AssumptionStatus; text?: string; params?: Record<string, number> };

function NumberField({ id, label, value, onCommit }: { id: string; label: string; value: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const [bad, setBad] = useState(false);
  function commit() {
    const n = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(n)) { setBad(true); return; }
    setBad(false);
    if (n !== value) onCommit(n);
  }
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mono-s block text-muted">{label}</label>
      <input
        id={id} type="number" inputMode="decimal" step="any" className="field mono mt-1! !px-2.5"
        value={draft} aria-invalid={bad} aria-describedby={bad ? `${id}-err` : undefined}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
      />
      {bad && <p id={`${id}-err`} className="mt-1! text-[0.75rem] font-medium text-breach">Enter a number.</p>}
    </div>
  );
}

export function AssumptionRow({ item, index, save, onPatch }: {
  item: Assumption; index: number; save: RowSave; onPatch: (patch: RowPatch, revert?: RowPatch) => void;
}) {
  const [text, setText] = useState(item.text);
  const [emptyErr, setEmptyErr] = useState(false);
  const info = checkInfo(item.check_type);
  const base = `a${index}`;
  const params = Object.entries(item.params ?? {}).filter(([, v]) => typeof v === "number");

  function commitText() {
    const t = text.trim();
    if (!t) { setEmptyErr(true); return; }
    setEmptyErr(false);
    if (t !== item.text) onPatch({ text: t });
  }
  const decide = (target: AssumptionStatus) => () => {
    const next: AssumptionStatus = item.status === target ? "proposed" : target;
    onPatch({ status: next }, { status: item.status });
  };

  const cell = "block px-4 py-3 md:table-cell md:align-top md:px-3";
  const tag = "mono-s mb-1! block uppercase tracking-wider text-muted md:hidden";
  const approved = item.status === "approved";
  const rejected = item.status === "rejected";

  return (
    <tr
      className="print-in block border-t border-line first:border-t-0 max-md:mb-3! max-md:border max-md:bg-paper md:table-row"
      data-status={item.status}
      style={{ animationDelay: `${Math.min(index, 14) * 60}ms` }}
    >
      <td className={`${cell} md:pl-4`}>
        <span className={tag}>Assumption {index + 1}</span>
        <label htmlFor={`${base}-text`} className="sr-only">Assumption {index + 1} sentence</label>
        <textarea
          id={`${base}-text`} rows={2} value={text} onChange={(e) => setText(e.target.value)} onBlur={commitText}
          aria-invalid={emptyErr} aria-describedby={emptyErr ? `${base}-text-err` : undefined}
          className={`field block !text-[0.9375rem] leading-snug [field-sizing:content] ${rejected ? "!text-muted" : ""}`}
        />
        {emptyErr && <p id={`${base}-text-err`} className="mt-1! text-[0.75rem] font-medium text-breach">The sentence cannot be empty.</p>}
      </td>
      <td className={cell}>
        <span className={tag}>Where it comes from</span>
        {item.source_quote && item.source_quote_origin ? (
          <blockquote className="border-l-2 border-ink pl-3 text-[0.875rem] leading-snug">
            <p className="mono-s mb-1! text-muted">{item.source_quote_origin === "cohort" ? "Matched by Cohort" : "From the protocol"}</p>
            &ldquo;{item.source_quote}&rdquo;
          </blockquote>
        ) : (
          <div className="text-[0.875rem] leading-snug">
            <p className="mono-s uppercase tracking-wider text-ink">Not stated in the protocol</p>
            {item.why && <p className="muted mt-1.5!">{item.why}</p>}
          </div>
        )}
      </td>
      <td className={cell}>
        <span className={tag}>Check</span>
        <p className="text-[0.9375rem] font-medium">{info.label}</p>
        <p className="mono-s muted mt-0.5!">{item.check_type}</p>
        <p className="muted mt-1.5! text-[0.8125rem] leading-snug">{info.watches}</p>
      </td>
      <td className={cell}>
        <span className={tag}>Thresholds</span>
        {params.length ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
            {params.map(([k, v]) => (
              <NumberField
                key={k} id={`${base}-p-${k}`} label={PARAM_LABEL[k] ?? k.replace(/_/g, " ")} value={v}
                onCommit={(n) => onPatch({ params: { ...item.params, [k]: n } })}
              />
            ))}
          </div>
        ) : (
          <p className="muted text-[0.8125rem]">No thresholds to set.</p>
        )}
      </td>
      <td className={`${cell} md:pr-4`}>
        <span className={tag}>Decision</span>
        <div role="group" aria-label={`Decision for assumption ${index + 1}`} className="flex gap-2 md:flex-col">
          <button type="button" aria-pressed={approved} onClick={decide("approved")} className={`btn flex-1 ${approved ? "" : "btn--ghost"}`}>
            {approved && <span aria-hidden="true">{"✓"}</span>}Approve
          </button>
          <button type="button" aria-pressed={rejected} onClick={decide("rejected")} className={`btn flex-1 ${rejected ? "" : "btn--ghost"}`}>
            {rejected && <span aria-hidden="true">{"×"}</span>}Reject
          </button>
        </div>
        <div role="status" className="mono-s mt-2! min-h-[1.25rem]">
          {save.pending > 0 ? (
            <span className="muted">Saving</span>
          ) : save.state === "error" ? (
            <span className="font-medium text-breach">
              Not saved{save.msg ? `: ${save.msg}` : ""}.{" "}
              <button type="button" onClick={save.retry} className="link inline-block min-h-[44px] font-medium uppercase md:min-h-0">Retry</button>
            </span>
          ) : save.state === "saved" ? (
            <span className="text-ok">{"✓"} Saved</span>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
