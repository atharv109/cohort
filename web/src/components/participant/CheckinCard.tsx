"use client";

import { useId, useState } from "react";
import type { Checkin } from "@/lib/api";

type Kind = "scale" | "yesno" | "text";

function kindOf(question: string): Kind {
  const q = question.toLowerCase();
  if (/1 to 5|1-5|1 \(|scale/.test(q)) return "scale";
  if (/yes\s*(\/|or)\s*no|yes or no/.test(q)) return "yesno";
  return "text";
}

/** A check-in printed onto the page. Answers go back as plain text. */
export function CheckinCard({ checkin, onAnswer }: { checkin: Checkin; onAnswer: (answer: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const kind = kindOf(checkin.question);

  async function send(answer: string) {
    const a = answer.trim();
    if (!a || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAnswer(a);
    } catch {
      setError("That did not send. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section className="slip print-in p-5" aria-labelledby="checkin-h">
      <p id="checkin-h" className="mono-s uppercase tracking-wider muted">A question from the study</p>
      <p className="mt-2! text-xl font-medium leading-snug">{checkin.question}</p>

      {kind === "scale" && (
        <div className="mt-4! grid grid-cols-5 gap-2" role="group" aria-label="Answer from 1 to 5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" className="btn btn--ghost mono min-h-14 text-xl" disabled={busy} onClick={() => void send(String(n))}>
              {n}
            </button>
          ))}
        </div>
      )}
      {kind === "yesno" && (
        <div className="mt-4! grid grid-cols-2 gap-2" role="group" aria-label="Answer yes or no">
          {["Yes", "No"].map((a) => (
            <button key={a} type="button" className="btn btn--ghost min-h-14 text-lg" disabled={busy} onClick={() => void send(a)}>
              {a}
            </button>
          ))}
        </div>
      )}

      <form className="mt-4!" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <label htmlFor={fieldId} className="mono-s muted">{kind === "text" ? "Your answer" : "Or write a short answer"}</label>
        <div className="mt-1.5! flex gap-2">
          <input
            id={fieldId}
            className="field min-h-12"
            value={text}
            maxLength={280}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="btn min-h-12 shrink-0" disabled={busy || !text.trim()}>Send</button>
        </div>
      </form>
      {error && <p role="alert" className="mt-3! text-breach">{error}</p>}
    </section>
  );
}
