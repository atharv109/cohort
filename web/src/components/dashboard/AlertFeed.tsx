"use client";
import { memo, useId, useMemo, useState } from "react";
import type { Deviation, EventRow } from "@/lib/api";
import { StateMark } from "@/components/ui/StateMark";
import { clock, describeEvent, errorText } from "./format";
import { useAwaiting, useLocal } from "./live";
import type { EventFeed } from "./useEvents";

const VISIBLE = 40;
/** Phones show the newest few until asked; from xl up the feed is a scroll region and shows them all. */
const PHONE_VISIBLE = 3;
const NO_NOTES: Deviation[] = [];

interface Props {
  feed: EventFeed | null;
  loading: boolean;
  error: unknown;
  deviations: Deviation[];
  awaiting: (e: EventRow, now: number) => boolean;
  onAddDeviation: (eventId: number, action: string) => Promise<void>;
}

export const AlertFeed = memo(function AlertFeed({ feed, loading, error, deviations, awaiting, onAddDeviation }: Props) {
  const [all, setAll] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const events = feed?.events ?? [];
  const shown = all ? events : events.slice(0, VISIBLE);
  const latestFresh = feed ? events.find((e) => e.id > feed.baselineId && e.severity !== "info") : undefined;
  const notes = useMemo(() => {
    const m = new Map<number, Deviation[]>();
    for (const d of deviations) if (d.event_id !== null) m.set(d.event_id, [...(m.get(d.event_id) ?? []), d]);
    return m;
  }, [deviations]);

  return (
    <section
      aria-labelledby="feed-h"
      className="sheet flex min-h-0 flex-col xl:sticky xl:top-[76px] xl:max-h-[calc(100dvh-92px)]"
    >
      <a href="#participants" className="mono-s sr-only px-4 py-2 underline focus:not-sr-only">Skip the alert feed</a>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id="feed-h" className="text-lg! font-semibold! tracking-tight">Alert feed</h2>
        <p className="mono-s muted">{events.length} events{"  ·  "}checks every 2 s</p>
      </header>
      <p className="sr-only" role="status">
        {latestFresh ? `New ${latestFresh.severity} alert: ${latestFresh.kind.replace(/_/g, " ")}` : ""}
      </p>
      {error != null && feed && (
        <p className="mono-s border-b border-line px-4 py-2 text-ink" role="status">Feed paused, retrying. {errorText(error)}</p>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        className="dash-feed min-h-0 flex-1 overflow-y-auto max-xl:max-h-[75dvh]"
        tabIndex={0}
        role="region"
        aria-label="Alert feed events, newest first"
      >
        {loading && !feed ? (
          <p className="px-4 py-6 muted">Reading the paper...</p>
        ) : events.length === 0 ? (
          <div className="px-4 py-8">
            <svg width="160" height="24" viewBox="0 0 160 24" fill="none" aria-hidden="true" className="mb-3! text-ink">
              <path d="M0 12h160" stroke="currentColor" strokeWidth="1.8" />
            </svg>
            <p className="font-medium">No alerts yet</p>
            <p className="mt-1! muted">Nothing has crossed a threshold. When a check changes state it prints here.</p>
          </div>
        ) : (
          <ol className="flex flex-col gap-3 p-3">
            {shown.map((e, i) => (
              <EventItem
                key={e.id}
                hideOnPhone={!phoneOpen && i >= PHONE_VISIBLE}
                e={e}
                fresh={!!feed && e.id > feed.baselineId}
                awaiting={awaiting}
                notes={notes.get(e.id) ?? NO_NOTES}
                onAdd={onAddDeviation}
              />
            ))}
          </ol>
        )}
        {!phoneOpen && events.length > PHONE_VISIBLE && (
          <div className="px-3 pb-3 xl:hidden">
            <button type="button" className="btn btn--ghost w-full" onClick={() => setPhoneOpen(true)}>
              Show all {events.length} events
            </button>
          </div>
        )}
        {!all && events.length > VISIBLE && (
          <div className={`px-3 pb-3 ${phoneOpen ? "" : "max-xl:hidden"}`}>
            <button type="button" className="btn btn--ghost w-full" onClick={() => setAll(true)}>
              Show {events.length - VISIBLE} older events
            </button>
          </div>
        )}
        {events.length > 0 && (all || events.length <= VISIBLE) && (
          <p className={`mono-s px-3 pb-3 text-center muted ${phoneOpen ? "" : "max-xl:hidden"}`}>End of the feed. {events.length} events.</p>
        )}
      </div>
      <div className="dash-fade max-xl:hidden" aria-hidden="true" />
      </div>
    </section>
  );
});

const EventItem = memo(function EventItem({
  e, fresh, awaiting, notes, onAdd, hideOnPhone,
}: { hideOnPhone: boolean; e: EventRow; fresh: boolean; awaiting: (e: EventRow, now: number) => boolean; notes: Deviation[]; onAdd: (id: number, action: string) => Promise<void> }) {
  const local = useLocal();
  const waiting = useAwaiting((now) => awaiting(e, now));
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fieldId = useId();
  const broken = e.severity === "broken";
  const explained = broken || (e.kind === "valid_days" && e.participant_id === null);

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await onAdd(e.id, text.trim());
      setText("");
      setOpen(false);
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={hideOnPhone ? "max-xl:hidden" : undefined}>
      <article
        className={`${broken ? "slip" : "sheet"} ${fresh ? "print-in" : ""} p-3`}
        data-state={e.severity}
        aria-label={`${e.kind.replace(/_/g, " ")}, ${e.severity}, ${clock(e.time, false, local)}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="mono-s">
            <time dateTime={e.time}>{clock(e.time, true, local)}</time>
            <span className="muted">{"  ·  "}</span>
            <span className="font-semibold">{e.participant_label ?? "Study"}</span>
          </p>
          {e.severity === "info" ? <StateMark state="ok" label="Recovered" /> : <StateMark state={e.severity} />}
        </div>
        <p className="mono-s mt-1! muted">{e.kind}</p>
        <p className="mt-2! text-[length:var(--t-app)] leading-snug">{describeEvent(e, local)}</p>

        {explained && (
          e.explanation ? (
            <div className="mt-3! border-t border-line pt-3">
              <p className="mono-s mb-1! muted">Explanation</p>
              <p className="text-[length:var(--t-app)] leading-snug">{e.explanation}</p>
            </div>
          ) : waiting ? (
            <div className="mt-3! border-t border-line pt-3" role="status">
              <p className="mono-s mb-2! muted">Explaining...</p>
              <div className="dash-explaining" aria-hidden="true" />
            </div>
          ) : (
            <p className="mono-s mt-3! border-t border-line pt-3 muted">No explanation was generated for this event.</p>
          )
        )}

        {notes.length > 0 && (
          <ul className="mt-3! flex flex-col gap-1.5 border-t border-line pt-3">
            {notes.map((n) => (
              <li key={n.id} className="text-sm">
                <span className="mono-s muted">Deviation noted {clock(n.created_at, false, local)}{n.noted_by ? ` by ${n.noted_by}` : ""}</span>
                <br />
                {n.action_taken}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3!">
          {open ? (
            <form onSubmit={save} className="flex flex-col gap-2">
              <label htmlFor={fieldId} className="mono-s block muted">What action was taken?</label>
              <textarea
                id={fieldId}
                className="field min-h-[72px] resize-y"
                rows={2}
                value={text}
                maxLength={500}
                onChange={(x) => setText(x.target.value)}
                autoFocus
              />
              {err && <p className="mono-s text-breach" role="alert">{err}</p>}
              <div className="flex gap-2">
                <button type="submit" className="btn" disabled={busy || !text.trim()}>{busy ? "Saving..." : "Save note"}</button>
                <button type="button" className="btn btn--ghost" onClick={() => { setOpen(false); setErr(null); }}>Cancel</button>
              </div>
            </form>
          ) : (
            <button type="button" className="draw min-h-[44px] text-sm" aria-label={`Add deviation note, ${e.kind.replace(/_/g, " ")}, ${clock(e.time, false, local)}`} onClick={() => setOpen(true)}>
              Add deviation note
            </button>
          )}
        </div>
      </article>
    </li>
  );
});
