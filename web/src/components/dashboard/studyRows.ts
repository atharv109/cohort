import type { Overview, State, StudySummary } from "@/lib/api";

export function worstState(assumptions: Overview["assumptions"]): State {
  const approved = assumptions.filter((a) => a.status === "approved");
  if (approved.some((a) => a.state === "broken")) return "broken";
  if (approved.some((a) => a.state === "warning")) return "warning";
  return "ok";
}

/** One study on the list page: the summary plus the state of each approved assumption. */
export interface Row extends StudySummary { state: State | null; broken: number; states: State[] }

export function toRow(s: StudySummary, o: Overview | null): Row {
  const approved = o ? o.assumptions.filter((a) => a.status === "approved") : [];
  return {
    ...s,
    state: o && approved.length ? worstState(o.assumptions) : null,
    broken: approved.filter((a) => a.state === "broken").length,
    states: approved.map((a) => a.state),
  };
}
