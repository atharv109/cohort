import type { Metadata } from "next";
import StudyList from "@/components/dashboard/StudyList";
import { toRow, type Row } from "@/components/dashboard/studyRows";
import type { Overview, StudySummary } from "@/lib/api";
import { serverNow, staffGet } from "@/lib/serverApi";

export const metadata: Metadata = { title: "Studies" };
export const dynamic = "force-dynamic";

export default async function DashboardIndex() {
  // First paint comes from the server. If the list is unavailable the client loads it and shows its own states.
  const studies = await staffGet<StudySummary[]>("/studies");
  let initial: { rows: Row[]; at: number } | null = null;
  if (studies) {
    const overviews = await Promise.all(studies.map((s) => staffGet<Overview>(`/studies/${encodeURIComponent(s.id)}/overview`)));
    initial = { rows: studies.map((s, i) => toRow(s, overviews[i])), at: serverNow() };
  }
  return <StudyList initial={initial} />;
}
