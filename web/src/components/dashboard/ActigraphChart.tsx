"use client";
import { memo, useCallback, useId, useMemo } from "react";
import { getEpochs, type ActigraphSeries, type Participant } from "@/lib/api";
import { errorText } from "./format";
import { usePoll } from "./usePoll";

const DAY = 86_400_000;
const EPOCH = 30_000;
const BUCKET = 5 * 60_000;
const LEFT = 66, RIGHT = 940, TOP = 34, BOTTOM = 222;

// Five-minute buckets split at contact changes and missing epochs. Keeping min/max
// as well as mean makes constant-count stretches visible without smoothing them.
function chartData(series: ActigraphSeries) {
  if (!series.start || !series.end) return null;
  const start = Date.parse(series.start), end = Date.parse(series.end);
  if (end <= start || !series.epochs.length) return null;
  const buckets: { start: number; end: number; skin: boolean | null; values: number[] }[] = [];
  for (const e of series.epochs) {
    const t = Date.parse(e.time);
    if (t < start || t >= end) continue;
    let b = buckets[buckets.length - 1];
    if (!b || b.end !== t || b.skin !== e.on_skin || Math.floor((b.start - start) / BUCKET) !== Math.floor((t - start) / BUCKET)) {
      b = { start: t, end: t, skin: e.on_skin, values: [] };
      buckets.push(b);
    }
    b.end = Math.min(end, t + EPOCH);
    if (e.activity !== null) b.values.push(e.activity);
  }
  const max = Math.max(1, ...buckets.map((b) => b.values.length ? Math.max(...b.values) : 0));
  const x = (t: number) => LEFT + (t - start) / (end - start) * (RIGHT - LEFT);
  const y = (v: number) => BOTTOM - v / max * (BOTTOM - TOP);
  let range = "", mean = "", skin = "";
  const off: { start: number; end: number }[] = [];
  for (const b of buckets) {
    if (b.skin === false) {
      const last = off[off.length - 1];
      if (last?.end === b.start) last.end = b.end;
      else off.push({ start: b.start, end: b.end });
    } else if (b.values.length) {
      const low = y(Math.min(...b.values)), high = y(Math.max(...b.values));
      range += `M${x(b.start)},${low}V${high}H${x(b.end)}V${low}Z`;
      mean += `M${x(b.start)},${y(b.values.reduce((a, v) => a + v, 0) / b.values.length)}H${x(b.end)}`;
    }
    if (b.skin !== null) skin += `M${x(b.start)},${b.skin ? 261 : 289}H${x(b.end)}`;
  }
  const days = Array.from({ length: Math.ceil((end - start) / DAY) }, (_, i) => {
    const t = start + i * DAY;
    const rows = series.epochs.filter((e) => Date.parse(e.time) >= t && Date.parse(e.time) < Math.min(t + DAY, end));
    return { t, date: new Date(t).toISOString().slice(0, 10), count: rows.length, offMin: rows.filter((e) => e.on_skin === false).length / 2 };
  });
  return { start, end, max, x, range, mean, skin, off, days };
}

export const ActigraphChart = memo(function ActigraphChart({ studyId, participant, dayCutHour, replayUntil }: {
  studyId: string; participant: Participant | undefined; dayCutHour: number; replayUntil: string | null;
}) {
  const id = participant?.id ?? "";
  const fetcher = useCallback(() => getEpochs(studyId, id), [studyId, id]);
  const poll = usePoll(fetcher, 5000, `${studyId}:${id}:${replayUntil}`, !!id);
  const view = useMemo(() => poll.data ? chartData(poll.data) : null, [poll.data]);
  const caption = useId();
  const invalid = participant?.valid_days?.days?.filter((d) => !d.valid) ?? [];
  return (
    <section aria-labelledby="epochs-h" className="sheet">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id="epochs-h" className="text-lg! font-semibold! tracking-tight">Actigraph epochs{participant && <span className="mono ml-2! text-base">{participant.label}</span>}</h2>
        <p className="mono-s muted">Activity counts per 30-s epoch · refreshes every 5 s</p>
      </header>
      <div className="px-4 py-3">
        {!participant ? <p className="muted py-10">Select a participant to view actigraph epochs.</p>
          : poll.loading ? <p className="muted py-10" role="status">Loading epochs...</p>
          : poll.error && !view ? <p className="py-10">Could not load epochs: {errorText(poll.error)}</p>
          : !view ? <p className="muted py-10">No actigraph epochs recorded in this window.</p>
          : <figure aria-describedby={caption}>
            {poll.error != null && <p role="status">Could not refresh epochs: {errorText(poll.error)}. Showing the last trace.</p>}
            <div className="overflow-x-auto">
              <svg viewBox="0 0 960 330" className="w-full min-w-[640px] text-ink" role="img" aria-label={`${participant.label}: actigraph activity counts with shaded off-wrist gaps, on skin / off band, and day boundaries.`} aria-describedby={caption}>
                <text x={LEFT} y={16} fontSize={12}>activity counts / 30 s</text>
                {[0, 0.5, 1].map((ratio) => {
                  const y = BOTTOM - ratio * (BOTTOM - TOP);
                  return <g key={ratio}><line x1={LEFT} x2={RIGHT} y1={y} y2={y} stroke="currentColor" opacity={0.12} /><text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize={11}>{Math.round(ratio * view.max)}</text></g>;
                })}
                {view.off.map((gap) => <rect key={gap.start} x={view.x(gap.start)} y={TOP} width={view.x(gap.end) - view.x(gap.start)} height={BOTTOM - TOP + 75} fill="currentColor" opacity={0.12}><title>{`Off wrist: ${new Date(gap.start).toISOString()} to ${new Date(gap.end).toISOString()}`}</title></rect>)}
                <path d={view.range} fill="currentColor" opacity={0.22} />
                <path d={view.mean} fill="none" stroke="currentColor" strokeWidth={1.2} />
                <text x={LEFT - 8} y={265} textAnchor="end" fontSize={11}>on skin</text>
                <text x={LEFT - 8} y={293} textAnchor="end" fontSize={11}>off</text>
                <path d={view.skin} fill="none" stroke="currentColor" strokeWidth={5} />
                {view.days.map((day, i) => {
                  const bad = invalid.find((d) => d.date === day.date);
                  return <g key={day.date}>
                    <line x1={view.x(day.t)} x2={view.x(day.t)} y1={TOP} y2={300} stroke="currentColor" strokeDasharray="3 4" opacity={0.5} />
                    <text x={view.x(day.t) + 5} y={318} fontSize={12}>Day {i + 1}</text>
                    {bad && <g><title>{`Day ${i + 1}: ${bad.note || bad.reasons.join("; ")}`}</title><path d={`M${view.x(day.t) + 6},229l5,9h-10Z`} fill="var(--breach, #C4220C)" /></g>}
                  </g>;
                })}
                <line x1={RIGHT} x2={RIGHT} y1={TOP} y2={300} stroke="currentColor" opacity={0.3} />
              </svg>
            </div>
            <details className="mono-s mt-2!">
              <summary className="min-h-6 cursor-pointer">Day summaries</summary>
              <table className="w-full text-left"><caption className="sr-only">Recorded epochs and validity by day for {participant.label}</caption>
                <thead><tr><th scope="col">Day</th><th scope="col">Epochs</th><th scope="col">Off wrist (min)</th><th scope="col">Validity</th></tr></thead>
                <tbody>{view.days.map((day, i) => {
                  const detail = participant.valid_days?.days?.find((d) => d.date === day.date);
                  return <tr key={day.date}><th scope="row">{i + 1}</th><td>{day.count}</td><td>{day.offMin}</td><td>{detail ? detail.valid ? "Valid" : `Invalid: ${detail.note || detail.reasons.join("; ")}` : "Not yet evaluated"}</td></tr>;
                })}</tbody>
              </table>
            </details>
            <figcaption id={caption} className="mono-s muted mt-2!">
              {new Date(view.start).toISOString()} to {new Date(view.end).toISOString()}. Days start at {String(dayCutHour).padStart(2, "0")}:00 UTC.
              {" "}Five-minute buckets show the mean and count range; shaded gaps are off wrist. Triangles mark invalid days.
            </figcaption>
          </figure>}
      </div>
    </section>
  );
});
