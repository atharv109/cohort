"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Time of the last successful response, as an external store so only the label that shows it re-renders. */
export interface Stamp { subscribe: (cb: () => void) => () => void; get: () => number | null }

export interface PollState<T> {
  data: T | null;
  error: unknown;
  stamp: Stamp;
  /** true until the first response or error arrives */
  loading: boolean;
  /** fetch now (coalesced if a request is already running) */
  refresh: () => void;
}

interface Slot<T> { key: string; data: T | null; error: unknown; settled: boolean }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Deep-compare `next` with `prev`; every unchanged subtree keeps its old identity (so memoized children skip). */
export function reuse<T>(prev: unknown, next: T): T {
  if (prev === next || !isObj(prev) || !isObj(next)) return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    let same = prev.length === next.length;
    const out = next.map((v, i) => { const r = reuse(prev[i], v); if (r !== prev[i]) same = false; return r; });
    return (same ? prev : out) as T;
  }
  if (Array.isArray(prev)) return next;
  const keys = Object.keys(next);
  let same = keys.length === Object.keys(prev).length;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const r = reuse(prev[k], (next as Record<string, unknown>)[k]);
    if (r !== prev[k] || !(k in prev)) same = false;
    out[k] = r;
  }
  return (same ? prev : out) as T;
}

const sameError = (a: unknown, b: unknown) =>
  a === b || (a instanceof Error && b instanceof Error && a.message === b.message && (a as { status?: number }).status === (b as { status?: number }).status);

function makeStamp(initial: number | null) {
  let at = initial;
  const cbs = new Set<() => void>();
  const stamp: Stamp = {
    subscribe: (cb) => { cbs.add(cb); return () => { cbs.delete(cb); }; },
    get: () => at,
  };
  return { stamp, set: (v: number) => { at = v; cbs.forEach((f) => f()); } };
}

/**
 * Polls `fetcher` every `intervalMs`.
 * - `initial` (server-rendered data) is shown at once and the first poll runs after one interval
 * - one request at a time (a refresh during a request runs once more right after it)
 * - paused while the tab is hidden, refreshes as soon as it is visible again
 * - results are dropped after unmount or when `key` changes (the api client takes no AbortSignal)
 * - an unchanged response keeps the previous state object, so nothing re-renders
 * - on error the last data is kept; if `stopOn(error)` is true polling stops until `refresh()`
 */
export function usePoll<T>(
  fetcher: () => Promise<T>, intervalMs: number, key = "", enabled = true, stopOn?: (e: unknown) => boolean,
  initial?: { data: T; at: number } | null,
): PollState<T> {
  const [slot, setSlot] = useState<Slot<T>>(() => ({ key, data: initial?.data ?? null, error: null, settled: !!initial }));
  const [clock] = useState(() => makeStamp(initial?.at ?? null));
  const fetcherRef = useRef(fetcher);
  const kickRef = useRef<() => void>(() => {});
  const stopOnRef = useRef(stopOn);
  const skipFirst = useRef(!!initial);

  useEffect(() => { fetcherRef.current = fetcher; stopOnRef.current = stopOn; });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let inflight = false;
    let again = false;
    let halted = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      clearTimeout(timer);
      if (alive) timer = setTimeout(tick, intervalMs);
    };

    async function tick() {
      clearTimeout(timer);
      if (!alive) return;
      halted = false;
      if (document.hidden) { schedule(); return; }
      if (inflight) { again = true; return; }
      inflight = true;
      try {
        const data = await fetcherRef.current();
        if (alive) {
          clock.set(Date.now());
          setSlot((s) => {
            if (s.key !== key) return { key, data, error: null, settled: true };
            const d = reuse(s.data, data);
            return d === s.data && s.error == null && s.settled ? s : { key, data: d, error: null, settled: true };
          });
        }
      } catch (error) {
        if (stopOnRef.current?.(error)) halted = true;
        if (alive) setSlot((s) => (s.key === key && s.settled && sameError(s.error, error) ? s : { key, data: s.key === key ? s.data : null, error, settled: true }));
      } finally {
        inflight = false;
        if (again && alive) { again = false; void tick(); } else if (!halted) schedule();
      }
    }

    kickRef.current = () => { void tick(); };
    const onVisible = () => { if (!document.hidden && !halted) void tick(); };
    document.addEventListener("visibilitychange", onVisible);
    if (skipFirst.current) { skipFirst.current = false; schedule(); } else void tick();

    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs, key, enabled, clock]);

  const refresh = useCallback(() => kickRef.current(), []);
  const current = slot.key === key;
  return {
    data: current ? slot.data : null,
    error: current ? slot.error : null,
    stamp: clock.stamp,
    loading: !(current && slot.settled),
    refresh,
  };
}
