import { memo } from "react";
import type { Overview } from "@/lib/api";
import { StateMark } from "@/components/ui/StateMark";
import { paramText } from "./format";
import { SinceLabel } from "./live";

type A = Overview["assumptions"][number];

function validDaysRule(params: A["params"]) {
  const p = { max_offwrist_min: 240, edge_offwrist_min: 60, edge_window_min: 10,
    malfunction_const_min: 60, min_sleep_h: 3, min_valid_days: 5, protocol_days: 7,
    day_cut_hour: 12, ...params };
  const duration = p.max_offwrist_min % 60 === 0 ? `${p.max_offwrist_min / 60} h` : `${p.max_offwrist_min} min`;
  const cut = p.day_cut_hour === 12 ? "noon to noon" : `${String(p.day_cut_hour).padStart(2, "0")}:00 to ${String(p.day_cut_hour).padStart(2, "0")}:00`;
  return `A day counts unless the watch is off for ${duration} or more, a ${p.edge_offwrist_min}-min off-wrist run lands within ${p.edge_window_min} min of sleep start or end, readings repeat for ${p.malfunction_const_min} min, or night sleep is under ${p.min_sleep_h} h. Needs ${p.min_valid_days} valid days in ${p.protocol_days}. Days run ${cut} UTC.`;
}

/** Each approved assumption is a threshold strip, never a card. */
export const Channels = memo(function Channels({ assumptions }: { assumptions: A[] }) {
  const approved = assumptions.filter((a) => a.status === "approved");
  const broken = approved.filter((a) => a.state === "broken").length;
  const warning = approved.filter((a) => a.state === "warning").length;
  return (
    <section aria-labelledby="channels-h" className="sheet">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id="channels-h" className="text-lg! font-semibold! tracking-tight">Assumption channels</h2>
        <p className="mono-s muted" role="status">
          {broken > 0 ? `${broken} of ${approved.length} broken` : warning > 0 ? `${warning} of ${approved.length} on watch` : `${approved.length} of ${approved.length} holding`}
        </p>
      </header>
      {approved.length === 0 ? (
        <p className="px-4 py-6 muted">No approved assumptions yet. Approve them while setting up the study and each one becomes a live channel here.</p>
      ) : (
        <ol className="grid xl:grid-cols-2 xl:[&>li:nth-child(odd)]:border-r xl:[&>li]:border-line">
          {approved.map((a, i) => <Strip key={a.id} a={a} index={i} />)}
        </ol>
      )}
    </section>
  );
});

const Strip = memo(function Strip({ a, index }: { a: A; index: number }) {
  return (
    <li className="dash-strip" data-state={a.state}>
      <div className="grid grid-cols-[2.25rem_1fr] items-start gap-x-2 px-3 py-3 sm:px-4">
        <span className="mono-s muted pt-1">C{index + 1}</span>
        <div className="min-w-0">
          <div className="grid items-start gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto]">
            <p className="min-w-0 text-[length:var(--t-app)] font-medium leading-snug">{a.text}</p>
            <div className="flex flex-col items-start gap-0.5 sm:items-end sm:text-right">
              <span key={`${a.state}-${a.state_since}`} className={`${a.state === "ok" ? "" : "print-in"} inline-block`}>
                <StateMark state={a.state} />
              </span>
              {a.state !== "ok" && <span className="mono-s muted">since <SinceLabel iso={a.state_since} /></span>}
            </div>
          </div>
          {a.check_type === "valid_days" ? <>
            <p className="mono-s mt-1! muted">{validDaysRule(a.params)}</p>
            <details className="mono-s mt-1! break-words muted">
              <summary className="min-h-6 cursor-pointer">details</summary>
              <p>{paramText(a.params)}</p>
            </details>
          </> : <p className="mono-s mt-1! break-words muted">
            <span className="text-ink">{a.check_type}</span>
            {Object.keys(a.params).length > 0 && <span>{"  ·  "}{paramText(a.params)}</span>}
          </p>}
        </div>
      </div>
    </li>
  );
});
