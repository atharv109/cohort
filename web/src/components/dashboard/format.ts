import { ApiError, type EventRow } from "@/lib/api";

/**
 * `local` false formats in en-US UTC: the server render and the hydration pass use it so the HTML matches,
 * then components switch to the viewer's locale and time zone (see useLocal in live.tsx).
 */
export function clock(t: string | number | Date, seconds = false, local = true): string {
  return new Date(t).toLocaleTimeString(local ? [] : "en-US", {
    hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), ...(local ? {} : { timeZone: "UTC" }),
  });
}

/** "2:14 PM" today, "Oct 23, 2:14 PM" on another day. */
export function sinceLabel(iso: string, now: number, local = true): string {
  const d = new Date(iso);
  const tz = local ? {} : { timeZone: "UTC" };
  if (d.toLocaleDateString("en-US", tz) === new Date(now).toLocaleDateString("en-US", tz)) return clock(d, false, local);
  return `${d.toLocaleDateString(local ? [] : "en-US", { month: "short", day: "numeric", ...tz })}, ${clock(d, false, local)}`;
}

export function relTime(iso: string | null, now: number): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

const parseDay = (s: string, local = true) => {
  const [y, m, d] = s.split("-").map(Number);
  return local ? new Date(y, m - 1, d) : new Date(Date.UTC(y, m - 1, d));
};

export function dateRange(start: string, end: string, local = true): string {
  const f = (s: string) => parseDay(s, local).toLocaleDateString(local ? [] : "en-US", { month: "short", day: "numeric", ...(local ? {} : { timeZone: "UTC" }) });
  return `${f(start)} to ${f(end)}`;
}

export function dayProgress(start: string, end: string, now: number, local = true): { day: number; total: number } {
  const s = parseDay(start, local).getTime();
  const total = Math.max(1, Math.round((parseDay(end, local).getTime() - s) / 864e5) + 1);
  const day = Math.floor((now - s) / 864e5) + 1;
  return { day: Math.min(Math.max(day, 1), total), total };
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const round = (v: number, p = 1) => String(Math.round(v * 10 ** p) / 10 ** p);
const sig = (v: number) => String(Number(v.toPrecision(2)));

/** One plain sentence for an event, built from its detail. */
export function describeEvent(e: EventRow, local = true): string {
  const d = e.detail ?? {};
  const who = e.participant_label ?? "A participant";
  let s: string;
  switch (e.kind) {
    case "valid_days": {
      s = typeof d.alert === "string" ? d.alert
        : `${d.n_warning ?? 0} of ${d.n_evaluated ?? 0} participants below the valid-day target${Array.isArray(d.below) && d.below.length ? `: ${d.below.join(", ")}` : ""}.`;
      break;
    }
    case "band_contact": {
      const t = num(d.seconds_off);
      s = t !== undefined ? `${who} has had no skin contact for ${round(t, 0)} s.` : `${who} lost skin contact.`;
      break;
    }
    case "non_wear_motion": {
      const since = typeof d.still_since === "string" ? ` since ${clock(d.still_since, false, local)}` : "";
      const mx = num(d.max_std);
      s = `${who}'s phone has been still${since}${mx !== undefined ? `, highest motion ${sig(mx)} g` : ""}.`;
      break;
    }
    case "data_gap": {
      const g = num(d.gap_s);
      s = g !== undefined ? `${who} sent no data for ${round(g, 0)} s.` : `${who} stopped sending data.`;
      break;
    }
    case "sampling_rate": {
      const m = num(d.mean_n), x = num(d.expected);
      s = m !== undefined && x !== undefined
        ? `${who} averages ${round(m)} samples per summary, expected about ${round(x)}.`
        : `${who} is sampling at the wrong rate.`;
      break;
    }
    case "wear_time": {
      const v = num(d.valid_minutes), r = num(d.required_minutes);
      s = v !== undefined && r !== undefined
        ? `${who} has ${round(v, 0)} valid wear minutes today and needs ${round(r, 0)} by now.`
        : `${who} is short on wear time today.`;
      break;
    }
    case "group_balance": {
      const a = d.active as Record<string, number> | undefined;
      const counts = a ? `Active participants: A ${a.A}, B ${a.B}. ` : "";
      const reason = typeof d.reason === "string" && d.reason ? d.reason.charAt(0).toUpperCase() + d.reason.slice(1) + "." : "Groups are balanced.";
      s = counts + reason;
      break;
    }
    case "dropout_projection": {
      const p = num(d.projected_completers), t = num(d.target_n), l = num(d.loss_per_day);
      s = p !== undefined && t !== undefined
        ? `Projected completers: ${round(p, 0)} against a target of ${round(t, 0)}${l !== undefined ? `, losing ${round(l)} a day` : ""}.`
        : "Projected completers changed.";
      break;
    }
    case "test_validity": {
      const a = num(d.projected_A), b = num(d.projected_B), m = num(d.min_n_per_group);
      s = a !== undefined && b !== undefined
        ? `Projected completers per group: A ${round(a, 0)}, B ${round(b, 0)}${m !== undefined ? `. The test needs ${round(m, 0)} in each` : ""}.`
        : "Projected group sizes changed.";
      break;
    }
    default:
      s = Object.entries(d).filter(([k]) => k !== "applicable" && k !== "label").map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v)}`).join(", ") || "Check changed state.";
  }
  return e.severity === "info" ? `Back within threshold. ${s}` : s;
}

export const paramText = (params: Record<string, number>) =>
  Object.entries(params).map(([k, v]) => `${k} ${v}`).join("  ·  ");

export const isAuthError = (e: unknown) => e instanceof ApiError && (e.status === 401 || e.status === 403);
export const isNotFound = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 422);

export const errorText = (e: unknown): string =>
  e instanceof ApiError ? `${e.status}: ${e.detail}` : e instanceof Error ? e.message : "Unknown error";

export const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Phone-motion non-wear threshold, in g. */
export const THRESHOLD = 0.006;
/** One chart point. */
export interface Pt { t: number; mag: number | null; skin: number | null; bpm: number | null }
