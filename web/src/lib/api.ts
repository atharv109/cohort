// Typed client for the Cohort FastAPI backend. Shapes mirror api/main.py.
// Staff calls send an Auth0 access token; device calls send the participant's device_token.
import { getAccessToken } from "@auth0/nextjs-auth0/client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
/** Local dev: skip login. Must match the backend's AUTH_DISABLED. */
export const AUTH_DISABLED = process.env.NEXT_PUBLIC_AUTH_DISABLED === "true";

export type State = "ok" | "warning" | "broken";
export type Group = "A" | "B";
export type CheckType =
  | "band_contact" | "non_wear_motion" | "data_gap" | "sampling_rate" | "wear_time"
  | "group_balance" | "dropout_projection" | "test_validity" | "valid_days" | "manual";
export type AssumptionStatus = "proposed" | "approved" | "rejected";

export interface StudySummary {
  id: string; name: string; join_code: string; start_date: string; end_date: string;
  target_n: number; created_at: string; participants: number;
}
export interface Study {
  id: string; name: string; join_code: string; start_date: string; end_date: string;
  target_n: number; owner_sub: string; planned_analysis: string | null; created_at: string;
  has_protocol: boolean;
}
export interface Assumption {
  id: string; text: string; source_quote?: string | null; source_quote_origin?: "gemini" | "cohort" | null; why?: string | null;
  check_type: CheckType; params: Record<string, number>;
  status: AssumptionStatus; state: State; state_since: string;
}
export interface ValidDaysDetail {
  applicable: boolean;
  days?: { date: string; valid: boolean; reasons: string[]; onset: string | null; offset: string | null; offwrist_min: number; note: string | null }[];
  valid_so_far?: number; days_completed?: number; remaining?: number; projected?: number;
  max_possible?: number; min_valid_days?: number; cannot_reach?: boolean; alert?: string | null;
}
export interface Participant {
  id: string; label: string; group: Group; status: "active" | "withdrawn";
  is_seeded: boolean; stopped: boolean; last_seen: string | null; state: State;
  valid_days: ValidDaysDetail | null;
}
export interface GroupCounts { enrolled: number; active: number; withdrawn: number; stopped: number }
export interface Overview {
  day: number | null;
  replay_until: string | null;
  study: { id: string; name: string; start_date: string; end_date: string; target_n: number; planned_analysis: string | null };
  participants: Participant[];
  assumptions: Pick<Assumption, "id" | "text" | "check_type" | "params" | "state" | "state_since" | "status">[];
  groups: Record<Group, GroupCounts>;
}
export interface SeriesPoint {
  bucket: string; mag_std: number | null; on_skin_any: boolean | null; bpm: number | null; n: number;
}
export interface ActigraphSeries {
  start: string | null; end: string | null;
  epochs: { time: string; activity: number | null; on_skin: boolean | null }[];
}
export interface EventRow {
  id: number; time: string; assumption_id: string | null; participant_id: string | null;
  participant_label: string | null; kind: string; severity: "info" | State;
  detail: Record<string, unknown>; explanation: string | null;
}
export interface Deviation {
  id: number; created_at: string; event_id: number | null; event_kind: string | null;
  event_severity: string | null; event_time: string | null; noted_by: string | null; action_taken: string;
}
export interface JoinResult { device_token: string; label: string; group: Group }
export interface Checkin { id: number; question: string; trigger: string; asked_at: string }
export interface MyReading {
  time: string; source: "phone" | "band"; n: number | null; mag_mean: number | null; mag_std: number | null;
  ir_mean: number | null; on_skin: boolean | null; bpm: number | null;
}
export type IngestBody =
  | { source: "phone"; n: number; mag_mean: number; mag_std: number }
  | { source: "band"; device_id?: string; ir_mean: number; on_skin: boolean; bpm?: number };

export class ApiError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail);
  }
}

let cached: { token: string; at: number } | null = null;
async function staffHeaders(): Promise<Record<string, string>> {
  if (AUTH_DISABLED) return {};
  if (!cached || Date.now() - cached.at > 5 * 60_000) {
    cached = { token: await getAccessToken(), at: Date.now() };
  }
  return { Authorization: `Bearer ${cached.token}` };
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body);
    } catch { /* keep statusText */ }
    throw new ApiError(res.status, detail);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}

async function staff<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(await staffHeaders()), ...(init.headers as Record<string, string>) };
  if (typeof init.body === "string") headers["Content-Type"] = "application/json";
  return parse<T>(await fetch(`${API_URL}${path}`, { ...init, headers }));
}

async function device<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) };
  if (typeof init.body === "string") headers["Content-Type"] = "application/json";
  return parse<T>(await fetch(`${API_URL}${path}`, { ...init, headers }));
}

const json = (body: unknown) => JSON.stringify(body);

// ── staff ────────────────────────────────────────────────────────────────
export const listStudies = () => staff<StudySummary[]>("/studies");
export const getStudy = (id: string) => staff<Study>(`/studies/${id}`);
export const createStudy = (b: { name: string; start_date: string; end_date: string; target_n: number }) =>
  staff<{ id: string; join_code: string }>("/studies", { method: "POST", body: json(b) });
/** Upload a protocol PDF/text file, or pass pasted text. Returns the proposed assumptions. */
export const uploadProtocol = (id: string, input: { file?: File; text?: string }) => {
  const form = new FormData();
  if (input.text) form.set("text", input.text);
  if (input.file) form.set("file", input.file);
  return staff<Assumption[]>(`/studies/${id}/protocol`, { method: "POST", body: form });
};
export const listAssumptions = (id: string) => staff<Assumption[]>(`/studies/${id}/assumptions`);
export const patchAssumption = (id: string, b: { status?: AssumptionStatus; text?: string; params?: Record<string, number> }) =>
  staff<Assumption & { study_id: string }>(`/assumptions/${id}`, { method: "PATCH", body: json(b) });
export const getOverview = (id: string) => staff<Overview>(`/studies/${id}/overview`);
export const replayStudy = (id: string, action: "next" | "reset") =>
  staff<{ replay_until: string; day: number; events_written: number }>(`/studies/${id}/replay/${action}`, { method: "POST" });
export const getSeries = (studyId: string, participantId: string, minutes = 60) =>
  staff<SeriesPoint[]>(`/studies/${studyId}/series?participant=${participantId}&minutes=${minutes}`);
export const getEpochs = (studyId: string, participantId: string) =>
  staff<ActigraphSeries>(`/studies/${studyId}/epochs?participant=${participantId}`);
/** `since` is the last event id you have; returns events with a larger id, ascending. */
export const getEvents = (id: string, since = 0) => staff<EventRow[]>(`/studies/${id}/events?since=${since}`);
export const injectDropout = (id: string, group: Group) =>
  staff<{ ok: true }>(`/studies/${id}/inject`, { method: "POST", body: json({ type: "dropout_spike", group }) });
export const resetInject = (id: string) =>
  staff<{ ok: true }>(`/studies/${id}/inject`, { method: "POST", body: json({ type: "reset" }) });
export const listDeviations = (id: string) => staff<Deviation[]>(`/studies/${id}/deviations`);
export const addDeviation = (id: string, b: { event_id?: number; action_taken: string; noted_by?: string }) =>
  staff<Deviation>(`/studies/${id}/deviations`, { method: "POST", body: json(b) });

/** CSV routes need the auth header, so fetch the blob and save it from a temporary link. */
export async function downloadCsv(path: "export.csv" | "deviations.csv", studyId: string, filename: string) {
  const res = await fetch(`${API_URL}/studies/${studyId}/${path}`, { headers: await staffHeaders() });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// ── public and participant ───────────────────────────────────────────────
export const joinInfo = async (code: string) =>
  parse<{ name: string }>(await fetch(`${API_URL}/join/${encodeURIComponent(code)}`));
export const joinStudy = async (code: string) =>
  parse<JoinResult>(await fetch(`${API_URL}/join/${encodeURIComponent(code)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: json({ consent: true }),
  }));
export const ingest = (token: string, body: IngestBody) =>
  device<{ ok: true; checkin_pending: boolean }>(token, "/ingest", { method: "POST", body: json(body) });
export const getCheckin = (token: string) => device<Checkin | null>(token, "/me/checkin");
export const answerCheckin = (token: string, id: number, answer: string) =>
  device<{ ok: true }>(token, `/me/checkin/${id}`, { method: "POST", body: json({ answer }) });
export const myData = (token: string) => device<MyReading[]>(token, "/me/data");
export const withdraw = (token: string) => device<{ ok: true; status: "withdrawn" }>(token, "/me/withdraw", { method: "POST" });

// ── device token storage (participants never log in) ─────────────────────
const KEY = "cohort.device";
export interface StoredDevice { token: string; label: string; group: Group; code: string }
export function saveDevice(d: StoredDevice) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode */ }
}
export function loadDevice(): StoredDevice | null {
  try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as StoredDevice) : null; } catch { return null; }
}
export function clearDevice() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}
