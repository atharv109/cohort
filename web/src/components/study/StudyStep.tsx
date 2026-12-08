"use client";

import { useState } from "react";
import { ApiError, createStudy } from "@/lib/api";
import type { CreatedStudy } from "./types";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function defaultDates() {
  const a = new Date();
  const b = new Date();
  b.setDate(b.getDate() + 14);
  return { start: iso(a), end: iso(b) };
}

export interface StudyDraft { name: string; start: string; end: string; target: string }
type Errors = Partial<Record<keyof StudyDraft, string>>;

function validate(d: StudyDraft): Errors {
  const e: Errors = {};
  if (!d.name.trim()) e.name = "Enter a name for the study.";
  if (!d.start) e.start = "Choose a start date.";
  if (!d.end) e.end = "Choose an end date.";
  else if (d.start && d.end <= d.start) e.end = "The end date must be after the start date.";
  const n = Number(d.target);
  if (!d.target.trim() || !Number.isInteger(n) || n < 1) e.target = "Enter a whole number of 1 or more.";
  else if (n > 100000) e.target = "Enter 100000 or fewer.";
  return e;
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mono-s block uppercase tracking-wider text-muted">{label}</label>
      <div className="mt-1.5!">{children}</div>
      {hint && <p id={`${id}-hint`} className="muted mt-1.5! text-[0.8125rem]">{hint}</p>}
      {error && <p id={`${id}-err`} className="mt-1.5! text-[0.8125rem] font-medium text-breach">{error}</p>}
    </div>
  );
}

export function StudyStep({ draft, onDraft, study, onCreated, onNext }: {
  draft: StudyDraft; onDraft: (d: StudyDraft) => void; study: CreatedStudy | null;
  onCreated: (s: CreatedStudy) => void; onNext: () => void;
}) {
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const set = (k: keyof StudyDraft) => (e: React.ChangeEvent<HTMLInputElement>) => onDraft({ ...draft, [k]: e.target.value });
  const describe = (k: keyof StudyDraft, hint = false) =>
    [errors[k] ? `f-${k}-err` : "", hint ? `f-${k}-hint` : ""].filter(Boolean).join(" ") || undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate(draft);
    setErrors(errs);
    setFailure("");
    const first = (Object.keys(errs) as (keyof StudyDraft)[])[0];
    if (first) { document.getElementById(`f-${first}`)?.focus(); return; }
    setBusy(true);
    try {
      const r = await createStudy({ name: draft.name.trim(), start_date: draft.start, end_date: draft.end, target_n: Number(draft.target) });
      onCreated({ id: r.id, join_code: r.join_code, name: draft.name.trim(), start: draft.start, end: draft.end, target: Number(draft.target) });
    } catch (err) {
      setFailure(err instanceof ApiError ? `The server said: ${err.detail}` : "Could not reach the server. Nothing was lost. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (study) {
    return (
      <div className="grid gap-5">
        <div className="slip print-in p-5 sm:p-6" role="status">
          <p className="mono-s uppercase tracking-wider text-muted">Join code</p>
          <p className="mono mt-2! break-all text-[2.25rem] font-medium leading-none tracking-[0.12em] sm:text-[3rem]">{study.join_code}</p>
          <p className="muted mt-3! text-[0.9375rem]">
            Participants enter this code, or open <span className="mono-s text-ink">/join/{study.join_code}</span> on their phone.
          </p>
        </div>
        <dl className="sheet grid grid-cols-2 gap-x-4 gap-y-4 p-4 sm:grid-cols-4 sm:p-5">
          {[["Study", study.name], ["Start", study.start], ["End", study.end], ["Target completers", String(study.target)]].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="mono-s uppercase tracking-wider text-muted">{k}</dt>
              <dd className="mono mt-1! break-words text-[0.9375rem]">{v}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className="btn" onClick={onNext}>Continue to protocol <span className="arrow" aria-hidden="true">&rarr;</span></button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="sheet grid gap-5 p-4 sm:p-6">
      <Field id="f-name" label="Study name" error={errors.name}>
        <input id="f-name" className="field" value={draft.name} onChange={set("name")} autoComplete="off" required
          aria-label="Study name" aria-invalid={!!errors.name} aria-describedby={describe("name")} placeholder="Sleep and activity pilot" />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="f-start" label="Start date" error={errors.start}>
          <input id="f-start" type="date" className="field mono" value={draft.start} onChange={set("start")} required
            aria-label="Start date" aria-invalid={!!errors.start} aria-describedby={describe("start")} />
        </Field>
        <Field id="f-end" label="End date" error={errors.end}>
          <input id="f-end" type="date" className="field mono" value={draft.end} onChange={set("end")} required
            aria-label="End date" aria-invalid={!!errors.end} aria-describedby={describe("end")} />
        </Field>
      </div>
      <Field id="f-target" label="Target completers" hint="The number of participants who must finish for your planned analysis." error={errors.target}>
        <input id="f-target" type="number" inputMode="numeric" min={1} step={1} className="field mono sm:max-w-[200px]" value={draft.target} onChange={set("target")} required
          aria-label="Target completers" aria-invalid={!!errors.target} aria-describedby={describe("target", true)} />
      </Field>
      {failure && <p role="alert" className="border-l-2 border-breach pl-3 text-[0.9375rem] font-medium text-breach">{failure}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="btn" disabled={busy} aria-busy={busy}>{busy ? "Creating" : "Create study"}</button>
        <span role="status" className="muted text-[0.8125rem]">{busy ? "Creating the study and its join code" : "You get the join code right after this."}</span>
      </div>
    </form>
  );
}
