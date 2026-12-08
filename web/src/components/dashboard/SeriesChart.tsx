"use client";
import dynamic from "next/dynamic";
import { memo, useCallback, useId, useMemo } from "react";
import { getSeries, type Participant, type SeriesPoint } from "@/lib/api";
import { clock, errorText, THRESHOLD, type Pt } from "./format";
import { RelativeTime } from "./live";
import { usePoll } from "./usePoll";
import { useWidth } from "./useWidth";

// Recharts is the heaviest dependency of the page: load it on demand, behind a box of the exact chart height.
const MAIN_H = 236;
const SKIN_H = 92;
const SeriesPlot = dynamic(() => import("./SeriesPlot"), {
  ssr: false,
  loading: () => <div style={{ height: MAIN_H }} aria-hidden="true" />,
});

const WINDOW_MIN = 60;

interface Fetched { raw: SeriesPoint[]; historic: boolean; fetchedAt: number }

export const SeriesChart = memo(function SeriesChart({ studyId, participant }: { studyId: string; participant: Participant | undefined }) {
  const id = participant?.id ?? "";
  const lastSeen = participant?.last_seen ?? null;

  const fetcher = useCallback(async (): Promise<Fetched> => {
    // Seeded participants stopped streaming when the study was seeded. Reach back to their last reading so the chart still has a trace.
    const ageMin = lastSeen ? (Date.now() - Date.parse(lastSeen)) / 60000 : 0;
    const historic = ageMin > WINDOW_MIN - 10;
    const minutes = historic ? Math.min(10080, Math.ceil(ageMin) + WINDOW_MIN) : WINDOW_MIN;
    return { raw: await getSeries(studyId, id, minutes), historic, fetchedAt: Date.now() };
  }, [studyId, id, lastSeen]);

  const poll = usePoll(fetcher, 5000, id, id !== "");

  const view = useMemo(() => {
    if (!poll.data) return null;
    const pts: Pt[] = poll.data.raw.map((r) => ({
      t: Date.parse(r.bucket),
      mag: r.mag_std,
      skin: r.on_skin_any === null ? null : r.on_skin_any ? 1 : 0,
      bpm: r.bpm,
    }));
    const end = poll.data.historic && pts.length ? pts[pts.length - 1].t + 60_000 : poll.data.fetchedAt;
    const start = end - WINDOW_MIN * 60_000;
    const data = pts.filter((p) => p.t >= start);
    const ticks: number[] = [];
    for (let t = Math.ceil((start + 300_000) / 600_000) * 600_000; t <= end; t += 600_000) ticks.push(t);
    const mags = data.map((p) => p.mag).filter((v): v is number => v !== null);
    const skinVals = data.map((p) => p.skin).filter((v): v is number => v !== null);
    const bpms = data.map((p) => p.bpm).filter((v): v is number => v !== null);
    return {
      data, start, end, ticks, historic: poll.data.historic,
      magMax: mags.length ? Math.max(...mags) : 0,
      magMin: mags.length ? Math.min(...mags) : 0,
      below: mags.filter((v) => v < THRESHOLD).length,
      mags: mags.length,
      skinOn: skinVals.filter((v) => v === 1).length,
      skins: skinVals.length,
      hasBpm: bpms.length > 0,
      bpmRange: bpms.length ? [Math.min(...bpms), Math.max(...bpms)] : [0, 0],
    };
  }, [poll.data]);

  const capId = useId();
  const [ref, width] = useWidth<HTMLDivElement>();

  const summary = !participant
    ? ""
    : !view || view.data.length === 0
      ? `${participant.label}: no readings in the window.`
      : `${participant.label}, group ${participant.group}: ${view.data.length} one-minute readings between ${clock(view.start)} and ${clock(view.end)}. ` +
        (view.mags ? `Phone motion ranged from ${view.magMin.toFixed(3)} to ${view.magMax.toFixed(3)} g, and ${view.below} of ${view.mags} minutes sat below the non-wear threshold of ${THRESHOLD} g. ` : "No phone motion readings. ") +
        (view.skins ? `Skin contact was on for ${Math.round((view.skinOn / view.skins) * 100)} percent of band readings.` : "No band skin contact readings.") +
        (view.hasBpm ? ` Heart rate ${Math.round(view.bpmRange[0])} to ${Math.round(view.bpmRange[1])} bpm.` : "");

  return (
    <section aria-labelledby="chart-h" className="sheet">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id="chart-h" className="text-lg! font-semibold! tracking-tight">
          Strip chart{participant ? <span className="mono ml-2! text-base">{participant.label}</span> : null}
        </h2>
        <p className="mono-s muted">
          {participant ? <>group {participant.group}{"  ·  "}last seen <RelativeTime iso={participant.last_seen} />{"  ·  "}refreshes every 5 s</> : "no participant selected"}
        </p>
      </header>

      <div className="px-2 pb-3 pt-3 sm:px-4">
        {!participant ? (
          <Empty title="Select a participant" body="Choose a tile in Participants to draw its last 60 minutes." />
        ) : poll.error != null && !view ? (
          <Empty title="Could not load the series" body={errorText(poll.error)} />
        ) : poll.loading ? (
          <div className="grid h-[300px] place-items-center mono-s muted" role="status">Loading trace...</div>
        ) : !view || view.data.length === 0 ? (
          <Empty
            title="No readings for this participant"
            body={<>Nothing was recorded in the last {WINDOW_MIN} minutes. Last seen <RelativeTime iso={participant.last_seen} />.</>}
          />
        ) : (
          <figure aria-describedby={capId}>
            <div ref={ref} className="w-full" style={{ minHeight: MAIN_H + (view.skins > 0 ? SKIN_H : 0) }}>
              {width > 0 && (
                <SeriesPlot width={width} data={view.data} start={view.start} end={view.end} ticks={view.ticks} hasBpm={view.hasBpm} skins={view.skins} />
              )}
            </div>
            <figcaption id={capId} className="mono-s mt-2! px-1 muted">
              {summary}
              {view.historic && " This participant stopped streaming, so the window ends at their last reading."}
              {!view.skins && " Band skin contact shows only when a band streams."}
            </figcaption>
          </figure>
        )}
      </div>
    </section>
  );
});

function Empty({ title, body }: { title: string; body: React.ReactNode }) {
  return (
    <div className="px-2 py-10">
      <svg width="200" height="24" viewBox="0 0 200 24" fill="none" aria-hidden="true" className="mb-3! text-ink">
        <path d="M0 12h200" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2 6" />
      </svg>
      <p className="font-medium">{title}</p>
      <p className="mt-1! max-w-[56ch] muted">{body}</p>
    </div>
  );
}
