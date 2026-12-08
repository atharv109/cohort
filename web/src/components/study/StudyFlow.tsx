"use client";

import { useEffect, useRef, useState } from "react";
import type { Assumption } from "@/lib/api";
import { ProtocolStep, type ProtocolDraft } from "./ProtocolStep";
import { ReviewStep } from "./ReviewStep";
import { StepIndicator } from "./StepIndicator";
import { StudyStep, defaultDates, type StudyDraft } from "./StudyStep";
import type { CreatedStudy, StepId } from "./types";

const COPY: Record<StepId, { kicker: string; title: string; lead: string }> = {
  1: { kicker: "Step 1 of 3", title: "Name the study", lead: "Set the dates and how many participants must finish. You get the join code right away." },
  2: { kicker: "Step 2 of 3", title: "Give Cohort the protocol", lead: "Drop a file, paste the text, or try the sample. Cohort lists what the study assumes." },
  3: { kicker: "Step 3 of 3", title: "Review the assumptions", lead: "Approve the ones worth watching. Every change saves as you make it." },
};

export function StudyFlow() {
  const [step, setStep] = useState<StepId>(1);
  const [reached, setReached] = useState<StepId>(1);
  const [draft, setDraft] = useState<StudyDraft>(() => {
    const d = defaultDates();
    return { name: "", start: d.start, end: d.end, target: "26" };
  });
  const [study, setStudy] = useState<CreatedStudy | null>(null);
  const [protocol, setProtocol] = useState<ProtocolDraft>({ text: "", file: null });
  const [items, setItems] = useState<Assumption[]>([]);
  const moved = useRef(false);

  // Move focus to the new step heading so keyboard and screen reader users land on it.
  useEffect(() => {
    if (!moved.current) { moved.current = true; return; }
    document.getElementById("step-heading")?.focus();
  }, [step]);

  const go = (s: StepId) => { setStep(s); setReached((r) => (s > r ? s : r)); };
  const copy = COPY[step];

  return (
    <div className="mx-auto! max-w-[1680px] px-[var(--gutter)] pb-16 pt-8 sm:pt-12">
      <h1 className="mono-s uppercase tracking-wider text-muted">New study</h1>
      <div className="mt-4!"><StepIndicator step={step} reached={reached} onGo={go} /></div>

      <section className={`mt-10! sm:mt-14! ${step === 3 ? "" : "lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-[var(--gutter)]"}`} aria-labelledby="step-heading">
        <div className="max-w-[560px] lg:pr-8">
          <p className="mono-s uppercase tracking-wider text-muted">{copy.kicker}</p>
          <h2 id="step-heading" tabIndex={-1} className="display mt-3! outline-none" style={{ fontSize: "var(--t-l)" }}>{copy.title}</h2>
          <p className="muted mt-4! text-[0.9375rem]">{copy.lead}</p>
        </div>

        <div className={`mt-8! lg:mt-0! ${step === 3 ? "lg:mt-8!" : "max-w-[760px]"}`}>
          {step === 1 && (
            <StudyStep draft={draft} onDraft={setDraft} study={study} onCreated={(s) => { setStudy(s); }} onNext={() => go(2)} />
          )}
          {step === 2 && study && (
            <ProtocolStep
              studyId={study.id} draft={protocol} onDraft={setProtocol} hasReviewed={items.length > 0}
              onRead={(rows) => {
                setItems((prev) => [...rows, ...prev.filter((a) => a.status !== "proposed")]);
                go(3);
              }}
            />
          )}
          {step === 3 && study && <ReviewStep studyId={study.id} items={items} setItems={setItems} onBack={() => go(2)} />}
        </div>
      </section>
    </div>
  );
}
