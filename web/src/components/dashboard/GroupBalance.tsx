import type { Group, Overview } from "@/lib/api";
import { StateMark } from "@/components/ui/StateMark";

const GROUPS: Group[] = ["A", "B"];

/** Per-group minimum from the approved test_validity check, else half of target_n. */
function minPerGroup(overview: Overview): number {
  for (const a of overview.assumptions) {
    const v = a.params?.min_n_per_group;
    if (a.status === "approved" && a.check_type === "test_validity" && typeof v === "number" && v > 0) return v;
  }
  return overview.study.target_n / 2;
}

/**
 * Group A and B drawn on ONE shared scale (0 to the larger enrolled count). Ink is projected completers,
 * hatched is the remainder, the tick is the per-group minimum. A group under the minimum turns its bar end
 * and number to the breach color, and says so in words.
 */
export function GroupBalance({ overview }: { overview: Overview }) {
  const { groups, study } = overview;
  const actigraph = overview.assumptions.some((a) => a.status === "approved" && a.check_type === "valid_days");
  const completers = (g: Group) => actigraph ? overview.participants.filter((p) => {
    const d = p.valid_days;
    return p.group === g && d?.applicable === true && typeof d.projected === "number"
      && typeof d.min_valid_days === "number" && d.projected >= d.min_valid_days;
  }).length : groups[g].active;
  const minN = minPerGroup(overview);
  const scaleMax = Math.max(1, minN, ...GROUPS.map((g) => groups[g].enrolled));
  const pct = (n: number) => `${Math.min(100, (n / scaleMax) * 100)}%`;
  const projected = completers("A") + completers("B");
  const short = projected < study.target_n;
  const tickAt = (minN / scaleMax) * 100;

  return (
    <section aria-labelledby="balance-h" className="sheet">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id="balance-h" className="text-lg! font-semibold! tracking-tight">Group balance</h2>
        <p className="mono-s">
          <span className="muted">Projected completers </span>
          <span className="text-[length:var(--t-app)] font-semibold">{projected}</span>
          <span className="muted"> of {study.target_n} target</span>
        </p>
      </header>
      {actigraph && <p className="mono-s muted px-4 pt-3">Completers are participants whose valid-day projection still reaches the minimum.</p>}

      <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-4 px-4 pb-4 pt-9 sm:grid-cols-[4rem_minmax(0,1fr)_9.5rem] sm:gap-x-4">
        {/* Shared overlay: the minimum tick crosses both bars. Sits in the track column and spans both rows. */}
        <div className="pointer-events-none relative col-start-2 row-span-2 row-start-1 self-stretch" aria-hidden="true">
          <div className="absolute -bottom-1 -top-3 w-0 border-l-2 border-dashed border-ink" style={{ left: `${tickAt}%` }} />
          <span
            className="mono-s absolute -top-8 whitespace-nowrap font-semibold"
            style={tickAt > 70 ? { right: `${100 - tickAt}%`, paddingRight: 6 } : { left: `${tickAt}%`, paddingLeft: 6 }}
          >
            Min {minN} per group
          </span>
        </div>

        {GROUPS.map((g, i) => {
          const c = groups[g];
          const count = completers(g);
          const lost = c.enrolled - count;
          const low = count < minN;
          const row = i + 1;
          return (
            <div key={g} className="contents">
              <h3 className="font-semibold! col-start-1" style={{ gridRow: row }}>
                <span className="sr-only">Group </span>
                <span aria-hidden="true" className="sm:hidden">{g}</span>
                <span aria-hidden="true" className="hidden sm:inline">Group {g}</span>
              </h3>
              <div
                className="relative col-start-2 h-8 border-b border-ink/40"
                style={{ gridRow: row }}
                role="img"
                aria-label={`Group ${g}: ${actigraph ? `${count} projected completers of ${c.enrolled} enrolled` : `${c.active} active of ${c.enrolled} enrolled, ${c.stopped} stopped, ${c.withdrawn} withdrawn`}. Minimum ${minN} per group. ${low ? "Below target." : "At target."}`}
              >
                <div className="dash-fill" style={{ width: pct(count) }}>
                  {low && <span className="absolute inset-y-0 right-0 w-1.5 bg-breach" />}
                </div>
                {lost > 0 && <div className="dash-stopped dash-hatch" style={{ left: pct(count), width: pct(lost) }} />}
              </div>
              <div className="col-start-3 flex flex-col items-end text-right sm:items-start sm:text-left" style={{ gridRow: row }}>
                <p className="mono leading-none">
                  <span className={`text-xl font-semibold ${low ? "text-breach" : ""}`}>{count}</span>
                  <span className="mono-s muted">{actigraph ? " of " : " / "}{c.enrolled}</span>
                </p>
                <p className="mt-1!">
                  {low ? <StateMark state="broken" label="Below target" /> : <StateMark state="ok" label="At target" />}
                </p>
              </div>
            </div>
          );
        })}

        {/* Axis */}
        <p className="mono-s muted col-start-2 -mt-2 flex justify-between" aria-hidden="true"><span>0</span><span>{scaleMax}</span></p>
      </div>

      <p className="mono-s muted flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line px-4 py-3">
        <span className="flex items-center gap-2"><span aria-hidden="true" className="inline-block h-3 w-5 bg-ink" />{actigraph ? "Projected completers" : "Active"}</span>
        <span className="flex items-center gap-2"><span aria-hidden="true" className="dash-hatch inline-block h-3 w-5 border border-ink" />{actigraph ? "Not projected to complete" : "Stopped or withdrawn"}</span>
        <span className="flex items-center gap-2"><span aria-hidden="true" className="inline-block h-3 w-0 border-l-2 border-dashed border-ink" />Minimum per group</span>
        <span>{short ? `Short by ${study.target_n - projected} overall.` : "Overall target met."}</span>
      </p>
    </section>
  );
}
