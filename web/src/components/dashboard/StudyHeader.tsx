import { memo } from "react";
import type { Overview } from "@/lib/api";
import { StateMark } from "@/components/ui/StateMark";
import { dateRange } from "./format";
import { DayBar, DayText, RefreshedAt, StreamStatus, useLocal } from "./live";
import { worstState } from "./studyRows";
import type { Stamp } from "./usePoll";

interface Props { overview: Overview; joinCode: string | null; stamp: Stamp; offline: boolean; children: React.ReactNode }

export const StudyHeader = memo(function StudyHeader({ overview, joinCode, stamp, offline, children }: Props) {
  const { study, participants, assumptions } = overview;
  const local = useLocal();
  const approved = assumptions.filter((a) => a.status === "approved");
  const validDays = approved.find((a) => a.check_type === "valid_days");
  const protocolTotal = validDays?.params.protocol_days ?? 7;
  const broken = approved.filter((a) => a.state === "broken").length;
  const worst = worstState(assumptions);

  return (
    <header className="sheet px-4 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className="mono-s muted">Study dashboard</p>
        <p className="mono-s flex flex-wrap items-center gap-x-2 gap-y-0.5" role="status">
          {offline ? (
            <span className="text-ink">Offline, showing the last data</span>
          ) : (
            <>
              <span className="flex items-center gap-2 whitespace-nowrap"><span className="live-dot" aria-hidden="true" /><span className="font-semibold">Checking every 2 s</span></span>
            </>
          )}
          <span className="muted"><RefreshedAt stamp={stamp} /></span>
        </p>
      </div>

      <div className="mt-3! grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <h1 className="display text-[length:clamp(1.9rem,1.1rem+2.8vw,3.4rem)]! [overflow-wrap:anywhere]">{study.name}</h1>
          <p className="mono mt-3! flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span>{dateRange(study.start_date, study.end_date, local)}</span>
            <span className="font-semibold">{validDays ? <>Day {overview.day ?? 0} of {protocolTotal}</> : <DayText start={study.start_date} end={study.end_date} />}</span>
            <span>{participants.length} participants</span>
            {joinCode && <span><span className="muted">join code </span><span className="font-semibold tracking-[0.08em]">{joinCode}</span></span>}
            <span className="flex items-center gap-2">
              <StateMark state={worst} label={worst === "ok" ? "All holding" : worst === "broken" ? `${broken} broken` : "On watch"} />
            </span>
          </p>
          <p className="mt-2!"><StreamStatus participants={participants} /></p>
          {validDays ? (
            <div className="mt-3! flex max-w-[28rem] gap-[3px]" aria-hidden="true">
              {Array.from({ length: protocolTotal }, (_, i) => (
                <span key={i} className={`h-[5px] flex-1 ${i < (overview.day ?? 0) ? "bg-ink" : "bg-ink/15"}`} />
              ))}
            </div>
          ) : <DayBar start={study.start_date} end={study.end_date} />}
        </div>
        <div className="lg:justify-self-end lg:max-w-[440px]">{children}</div>
      </div>
    </header>
  );
});
