"use client";
import { createContext, useContext, useSyncExternalStore } from "react";
import { StateMark } from "@/components/ui/StateMark";
import { clock, dayProgress, relTime, sinceLabel } from "./format";
import type { Stamp } from "./usePoll";

/**
 * One shared 1 s clock for the whole page. Components subscribe with a selector and only re-render
 * when the string they show changes ("5 min ago" re-renders once a minute, "3 d ago" never).
 */
const subs = new Set<() => void>();
let current = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function tick() {
  if (document.hidden) return;
  current = Date.now();
  subs.forEach((f) => f());
}
function subscribe(cb: () => void) {
  subs.add(cb);
  if (subs.size === 1) { current = Date.now(); timer = setInterval(tick, 1000); }
  return () => {
    subs.delete(cb);
    if (subs.size === 0) { clearInterval(timer); timer = undefined; }
  };
}
const getNow = () => current || (current = Date.now());

/** Server render time, so the first client render matches the HTML. */
export const SeedNow = createContext<number>(0);

function useNowSelect<T extends string | boolean>(select: (now: number) => T): T {
  const seed = useContext(SeedNow);
  return useSyncExternalStore(subscribe, () => select(getNow()), () => select(seed));
}

const noop = () => () => {};
/** false on the server and during hydration (UTC en-US text), true once the browser can format in its own zone. */
export function useLocal(): boolean {
  return useSyncExternalStore(noop, () => true, () => false);
}

export function RelativeTime({ iso }: { iso: string | null }) {
  return <>{useNowSelect((n) => relTime(iso, n))}</>;
}

export function SinceLabel({ iso }: { iso: string }) {
  const local = useLocal();
  return <>{useNowSelect((n) => sinceLabel(iso, n, local))}</>;
}

function useDay(start: string, end: string): [number, number] {
  const local = useLocal();
  const s = useNowSelect((n) => { const d = dayProgress(start, end, n, local); return `${d.day}/${d.total}`; });
  const [day, total] = s.split("/").map(Number);
  return [day, total];
}

export function DayText({ start, end }: { start: string; end: string }) {
  const [day, total] = useDay(start, end);
  return <>Day {day} of {total}</>;
}

export function DayBar({ start, end }: { start: string; end: string }) {
  const [day, total] = useDay(start, end);
  return (
    <div className="mt-3! flex max-w-[28rem] gap-[3px]" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-[5px] flex-1 ${i < day ? "bg-ink" : "bg-ink/15"}`} />
      ))}
    </div>
  );
}

/** "refreshed 3:04:05 PM", re-rendered on its own when a poll succeeds. */
export function RefreshedAt({ stamp }: { stamp: Stamp }) {
  const local = useLocal();
  const at = useSyncExternalStore(stamp.subscribe, stamp.get, stamp.get);
  return <>{at ? `refreshed ${clock(at, true, local)}` : "connecting"}</>;
}

/** True while a broken event is still waiting for its explanation; flips once. */
export function useAwaiting(test: (now: number) => boolean): boolean {
  return useNowSelect(test);
}

const LIVE_WINDOW_MS = 120_000;

/**
 * Separate from the "checking" indicator: says whether any participant streamed in the last 2 minutes.
 * A quiet system shows a caution line instead of reading as an all-clear.
 */
export function StreamStatus({ participants }: { participants: { is_seeded: boolean; last_seen: string | null }[] }) {
  const key = useNowSelect((now) => {
    let live = 0;
    let latest = 0;
    for (const p of participants) {
      const t = p.last_seen ? Date.parse(p.last_seen) : 0;
      if (t > latest) latest = t;
      if (!p.is_seeded && t && now - t < LIVE_WINDOW_MS) live++;
    }
    return `${live}|${latest ? relTime(new Date(latest).toISOString(), now) : "never"}`;
  });
  const [liveText, last] = key.split("|");
  const live = Number(liveText);
  const allSeeded = participants.length > 0 && participants.every((p) => p.is_seeded);
  if (live > 0) return <span className="mono-s text-ink">{live} streaming now</span>;
  return (
    <span className="mono-s flex flex-wrap items-center gap-x-3 gap-y-1">
      <StateMark state="warning" className="normal-case! tracking-normal!" label={last === "never" ? "No readings yet" : `Last reading ${last}`} />
      {allSeeded && <span className="text-caution">No live streams. Seeded data only.</span>}
    </span>
  );
}
