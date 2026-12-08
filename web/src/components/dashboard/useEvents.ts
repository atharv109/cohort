"use client";
import { useCallback, useRef, useState } from "react";
import { getEvents, type EventRow } from "@/lib/api";
import { usePoll } from "./usePoll";

export interface EventFeed { events: EventRow[]; baselineId: number }

/** How long a broken event without an explanation is shown as "Explaining" before we give up. */
const EXPLAIN_GRACE_MS = 120_000;
const FULL_REFRESH_MS = 5_000;

const byNewest = (rows: Map<number, EventRow>) => [...rows.values()].sort((a, b) => b.id - a.id);

interface Store {
  rows: Map<number, EventRow>;
  /** Local first-seen time per event, to bound the "Explaining" wait without trusting the browser clock. */
  seenAt: Map<number, number>;
  lastFull: number;
  baseline: number | null;
  feed: EventFeed | null;
  reload: boolean;
}

function createStore(initial: { events: EventRow[]; at: number } | null | undefined): Store {
  const s: Store = { rows: new Map(), seenAt: new Map(), lastFull: 0, baseline: null, feed: null, reload: false };
  if (initial) {
    let max = 0;
    for (const e of initial.events) {
      s.rows.set(e.id, e);
      s.seenAt.set(e.id, initial.at);
      if (e.id > max) max = e.id;
    }
    s.baseline = max;
    s.feed = { events: byNewest(s.rows), baselineId: max };
  }
  return s;
}

export function useEvents(studyId: string, initial?: { events: EventRow[]; at: number } | null) {
  const [seed] = useState(() => createStore(initial));
  const store = useRef(seed);

  const fetcher = useCallback(async (): Promise<EventFeed> => {
    const st = store.current;
    const rows = st.rows;
    const now = Date.now();
    let maxId = 0;
    let minPending = Infinity;
    rows.forEach((e, id) => {
      if (id > maxId) maxId = id;
      if (isAwaitingExplanation(e, st.seenAt.get(id) ?? now, now) && id < minPending) minPending = id;
    });
    // Fast path: only events newer than the last one we hold (every 2 s).
    // Slow path: when an explanation is pending, re-read from the oldest pending event (every ~5 s) and merge by id.
    const full = maxId === 0 || (minPending !== Infinity && now - st.lastFull >= FULL_REFRESH_MS);
    const reload = st.reload;
    st.reload = false;
    const since = reload || maxId === 0 ? 0 : full ? minPending - 1 : maxId;
    let fresh: EventRow[];
    try {
      fresh = await getEvents(studyId, since);
    } catch (error) {
      if (reload) st.reload = true;
      throw error;
    }
    if (reload) { rows.clear(); st.seenAt.clear(); }
    if (full) st.lastFull = now;
    for (const e of fresh) {
      rows.set(e.id, e);
      if (!st.seenAt.has(e.id)) st.seenAt.set(e.id, now);
    }
    if (st.baseline === null) {
      let max = 0;
      rows.forEach((_, id) => { if (id > max) max = id; });
      st.baseline = max;
    }
    return { events: byNewest(rows), baselineId: st.baseline };
  }, [studyId]);

  const poll = usePoll(fetcher, 2000, studyId, true, undefined, initial && seed.feed ? { data: seed.feed, at: initial.at } : null);
  const { refresh: refreshPoll } = poll;
  const reload = useCallback(() => { store.current.reload = true; refreshPoll(); }, [refreshPoll]);
  const awaiting = useCallback((e: EventRow, now: number) => isAwaitingExplanation(e, store.current.seenAt.get(e.id) ?? now, now), []);
  return { ...poll, reload, awaiting };
}

function isAwaitingExplanation(e: EventRow, seen: number, now: number) {
  return (e.severity === "broken" || (e.kind === "valid_days" && e.participant_id === null))
    && !e.explanation && now - seen < EXPLAIN_GRACE_MS;
}
