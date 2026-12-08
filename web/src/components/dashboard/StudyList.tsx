"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getOverview, listStudies, type State } from "@/lib/api";
import { StateMark } from "@/components/ui/StateMark";
import { dateRange, errorText, isAuthError } from "./format";
import { AuthPanel, OfflinePanel } from "./ErrorStates";
import { toRow, type Row } from "./studyRows";
import { usePoll } from "./usePoll";

async function load(): Promise<Row[]> {
  const studies = await listStudies();
  return Promise.all(studies.map(async (s) => toRow(s, await getOverview(s.id).catch(() => null))));
}

export default function StudyList({ initial }: { initial?: { rows: Row[]; at: number } | null }) {
  const poll = usePoll(load, 10000, "studies", true, isAuthError, initial ? { data: initial.rows, at: initial.at } : null);
  const rows = poll.data;

  if (poll.error && isAuthError(poll.error)) return <AuthPanel />;
  if (!rows) {
    if (poll.error) return <OfflinePanel error={poll.error} onRetry={poll.refresh} />;
    return (
      <div className="mx-auto! max-w-[1280px] px-[var(--gutter)] py-8" role="status">
        <div className="sheet h-[180px]" />
        <h1 className="sr-only">Loading studies</h1>
      </div>
    );
  }

  return (
    <div className="mx-auto! max-w-[1280px] px-[var(--gutter)] py-8">
      <div>
        <p className="mono-s muted">Researcher</p>
        <h1 className="display text-[length:clamp(2rem,1.2rem+3vw,3.6rem)]!">Studies</h1>
      </div>
      {poll.error != null && (
        <p className="mono-s mt-4! border border-ink bg-paper px-3 py-2" role="alert">Could not refresh the list, showing the last data. {errorText(poll.error)}</p>
      )}

      {rows.length === 0 ? (
        <div className="sheet mt-8! p-8 sm:p-12">
          <svg width="200" height="24" viewBox="0 0 200 24" fill="none" aria-hidden="true" className="mb-4! text-ink">
            <path d="M0 12h200" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <h2 className="text-[length:var(--t-m)]! font-semibold! tracking-tight">No studies yet</h2>
          <p className="mt-2! max-w-[52ch] muted">Upload a protocol and Cohort turns its assumptions into live checks.</p>
          <Link href="/study/new" className="btn mt-6!">Create the first study</Link>
        </div>
      ) : (
        <div className="mt-8! grid items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_14rem]">
          <ul className="sheet self-start">
            {rows.map((r) => <StudyRow key={r.id} r={r} />)}
          </ul>
          <Link
            href="/study/new"
            className="group flex min-h-[88px] flex-col justify-between gap-6 border border-dashed border-ink p-4 hover:bg-ink/[0.04] lg:self-start lg:min-h-[220px]"
          >
            <span className="mono-s muted">Add</span>
            <span className="text-[length:var(--t-m)] font-semibold leading-tight tracking-tight">New study</span>
          </Link>
        </div>
      )}
    </div>
  );
}

const GLYPH: Record<State, string> = { ok: "M2 6.5l2.6 2.6L10 3.4", warning: "M6 2.2v4.6M6 9.4v.2", broken: "M2.6 2.6l6.8 6.8M9.4 2.6L2.6 9.4" };
const WORD: Record<State, string> = { ok: "holding", warning: "on watch", broken: "broken" };

/** One small square per assumption, each with its state glyph. */
function StatusStrip({ states }: { states: State[] }) {
  const count = (s: State) => states.filter((x) => x === s).length;
  const label = `${states.length} assumptions: ${(["ok", "warning", "broken"] as State[]).filter(count).map((s) => `${count(s)} ${WORD[s]}`).join(", ")}`;
  return (
    <ul className="flex flex-wrap gap-1" role="img" aria-label={label}>
      {states.map((s, i) => (
        <li
          key={i}
          data-state={s}
          className={`grid h-8 w-8 place-items-center border ${s === "broken" ? "border-breach bg-breach text-white" : s === "warning" ? "border-caution text-caution" : "border-ok text-ok"}`}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={GLYPH[s]} /></svg>
        </li>
      ))}
    </ul>
  );
}

function CopyCode({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setDone(true);
      clearTimeout(t.current);
      t.current = setTimeout(() => setDone(false), 1800);
    } catch { /* clipboard blocked: the code stays readable on screen */ }
  }
  return (
    <span className="relative z-10 flex items-center gap-2">
      <span className="mono-s muted">Join code</span>
      <span className="mono text-[15px] font-semibold tracking-[0.08em]">{code}</span>
      <button type="button" className="btn btn--ghost min-h-11 px-3 text-sm" onClick={copy} aria-label={`Copy join code ${code}`}>
        {done ? "Copied" : "Copy"}
      </button>
      <span className="sr-only" role="status">{done ? "Join code copied" : ""}</span>
    </span>
  );
}

function StudyRow({ r }: { r: Row }) {
  return (
    <li className="group relative grid gap-x-8 gap-y-4 border-b border-line px-4 py-8 before:absolute before:left-0 before:top-0 before:h-full before:w-[3px] before:origin-top before:scale-y-0 before:bg-ink before:transition-transform before:duration-500 before:ease-out last:border-b-0 focus-within:before:scale-y-100 motion-reduce:before:transition-none sm:px-6 md:grid-cols-[minmax(0,1fr)_auto] hover:before:scale-y-100">
      <div className="min-w-0">
        <h2 className="text-[length:clamp(1.8rem,1.2rem+2vw,2.8rem)] font-semibold leading-[1.02] tracking-tight [overflow-wrap:anywhere]">
          <Link href={`/dashboard/${r.id}`} className="after:absolute after:inset-0 after:content-['']">{r.name}</Link>
        </h2>
        <p className="mono-s mt-2! muted">
          {dateRange(r.start_date, r.end_date)}{"  ·  "}{r.participants} participants
        </p>
      </div>
      <div className="flex flex-col gap-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-end">
          {r.states.length > 0 ? <StatusStrip states={r.states} /> : null}
          {r.state ? <StateMark state={r.state} label={r.state === "ok" ? "All holding" : r.state === "broken" ? `${r.broken} broken` : "On watch"} /> : <span className="mono-s muted">No checks yet</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 md:justify-end">
          <CopyCode code={r.join_code} />
          <span className="draw text-sm" aria-hidden="true">Open dashboard</span>
        </div>
      </div>
    </li>
  );
}
