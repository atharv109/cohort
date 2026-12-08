"use client";
import { useCallback, useMemo, useState } from "react";
import { addDeviation, getOverview, getStudy, listDeviations, type Deviation, type EventRow, type Overview, type Study } from "@/lib/api";
import { AlertFeed } from "./AlertFeed";
import { Channels } from "./Channels";
import { Controls } from "./Controls";
import { AuthPanel, NotFoundPanel, OfflinePanel, RetryBanner } from "./ErrorStates";
import { DashStyles } from "./DashStyles";
import { clock, isAuthError, isNotFound } from "./format";
import { GroupBalance } from "./GroupBalance";
import { SeedNow } from "./live";
import { ParticipantGrid, sortParticipants } from "./ParticipantGrid";
import { SeriesChart } from "./SeriesChart";
import { ActigraphChart } from "./ActigraphChart";
import { StudyHeader } from "./StudyHeader";
import { useEvents } from "./useEvents";
import { usePoll } from "./usePoll";

const fatal = (e: unknown) => isAuthError(e) || isNotFound(e);

/** What the server fetched for the first paint. Each part is null when its request failed; the client then loads it itself. */
export interface DashboardInitial {
  at: number;
  overview: Overview;
  study: Study | null;
  events: EventRow[] | null;
  deviations: Deviation[] | null;
}

export default function Dashboard({ studyId, initial }: { studyId: string; initial?: DashboardInitial | null }) {
  const at = initial?.at ?? 0;
  const [seed] = useState(() => initial?.at ?? Date.now());
  const overview = usePoll(() => getOverview(studyId), 2000, studyId, true, fatal, initial ? { data: initial.overview, at } : null);
  const study = usePoll(() => getStudy(studyId), 60000, studyId, true, fatal, initial?.study ? { data: initial.study, at } : null);
  const events = useEvents(studyId, initial?.events ? { events: initial.events, at } : null);
  const devs = usePoll(() => listDeviations(studyId), 10000, studyId, true, fatal, initial?.deviations ? { data: initial.deviations, at } : null);
  const [picked, setPicked] = useState<string | null>(null);

  const data = overview.data;
  const participants = data?.participants;
  const sorted = useMemo(() => (participants ? sortParticipants(participants) : []), [participants]);

  const { refresh: refreshOverview } = overview;
  const { refresh: refreshEvents } = events;
  const { reload: reloadEvents } = events;
  const { refresh: refreshDevs } = devs;
  const refreshAll = useCallback(() => { refreshOverview(); refreshEvents(); refreshDevs(); }, [refreshOverview, refreshEvents, refreshDevs]);
  const refreshReplay = useCallback(() => { refreshOverview(); reloadEvents(); refreshDevs(); }, [refreshOverview, reloadEvents, refreshDevs]);
  const onAddDeviation = useCallback(async (eventId: number, action: string) => {
    await addDeviation(studyId, { event_id: eventId, action_taken: action });
    refreshDevs();
  }, [studyId, refreshDevs]);
  const deviations = useMemo(() => devs.data ?? [], [devs.data]);

  if (overview.error && isAuthError(overview.error)) return <AuthPanel />;
  if (overview.error && isNotFound(overview.error)) return <NotFoundPanel />;
  if (!data) {
    if (overview.error) return <OfflinePanel error={overview.error} onRetry={overview.refresh} />;
    return <DashboardSkeleton />;
  }

  const selectedId = picked && data.participants.some((p) => p.id === picked) ? picked : (sorted[0]?.id ?? null);
  const selected = data.participants.find((p) => p.id === selectedId);
  const joinCode = study.data?.join_code ?? null;
  const lastOk = overview.stamp.get();
  const validDays = data.assumptions.find((a) => a.status === "approved" && a.check_type === "valid_days");

  return (
    <SeedNow.Provider value={seed}>
      <div className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-5">
        <DashStyles />
        {overview.error != null && (
          <RetryBanner
            error={overview.error}
            since={lastOk ? clock(lastOk, true) : null}
            onRetry={refreshAll}
          />
        )}
        <StudyHeader overview={data} joinCode={joinCode} stamp={overview.stamp} offline={overview.error != null}>
          <Controls studyId={studyId} studyName={data.study.name} joinCode={joinCode}
            replay={!!validDays} allowInject={!validDays}
            onChanged={refreshAll} onReplayChanged={refreshReplay} />
        </StudyHeader>

        {/* One grid. Phone order is source order: channels, feed, chart, tiles, balance. From xl the feed is a sticky right column. */}
        <div className="mt-5! grid items-start gap-5 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-8 xl:col-start-1"><Channels assumptions={data.assumptions} /></div>
          <div className="min-w-0 xl:col-span-4 xl:col-start-9 xl:row-span-4 xl:row-start-1">
            <AlertFeed
              feed={events.data}
              loading={events.loading}
              error={events.error}
              deviations={deviations}
              awaiting={events.awaiting}
              onAddDeviation={onAddDeviation}
            />
          </div>
          <div className="min-w-0 xl:col-span-8 xl:col-start-1">{validDays
            ? <ActigraphChart studyId={studyId} participant={selected} dayCutHour={validDays.params.day_cut_hour ?? 12} replayUntil={data.replay_until} />
            : <SeriesChart studyId={studyId} participant={selected} />}</div>
          <div className="min-w-0 xl:col-span-8 xl:col-start-1"><ParticipantGrid participants={data.participants} assumptions={data.assumptions} selectedId={selectedId} onSelect={setPicked} /></div>
          <div className="min-w-0 xl:col-span-8 xl:col-start-1"><GroupBalance overview={data} /></div>
        </div>
      </div>
    </SeedNow.Provider>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-5" role="status" aria-label="Loading the dashboard">
      <div className="sheet h-[150px]" />
      <div className="mt-5! grid gap-5 xl:grid-cols-12">
        <div className="flex flex-col gap-5 xl:col-span-8">
          <div className="sheet h-[260px]" />
          <div className="sheet h-[200px]" />
        </div>
        <div className="sheet h-[420px] xl:col-span-4" />
      </div>
      <h1 className="sr-only">Loading the study dashboard</h1>
    </div>
  );
}
