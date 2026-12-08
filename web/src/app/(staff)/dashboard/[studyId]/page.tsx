import type { Metadata } from "next";
import Dashboard, { type DashboardInitial } from "@/components/dashboard/Dashboard";
import type { Deviation, EventRow, Overview, Study } from "@/lib/api";
import { serverNow, staffGetAll } from "@/lib/serverApi";

export const metadata: Metadata = { title: "Study dashboard" };

export default async function StudyDashboardPage({ params }: { params: Promise<{ studyId: string }> }) {
  const { studyId } = await params;
  const id = encodeURIComponent(studyId);
  // First paint comes from the server. If the overview is unavailable the client loads and shows its own error states.
  const [overview, study, events, deviations] = await staffGetAll([
    `/studies/${id}/overview`, `/studies/${id}`, `/studies/${id}/events?since=0`, `/studies/${id}/deviations`,
  ] as const);
  const initial: DashboardInitial | null = overview
    ? {
        at: serverNow(),
        overview: overview as Overview,
        study: (study as Study | null) ?? null,
        events: (events as EventRow[] | null) ?? null,
        deviations: (deviations as Deviation[] | null) ?? null,
      }
    : null;
  return <Dashboard key={studyId} studyId={studyId} initial={initial} />;
}
