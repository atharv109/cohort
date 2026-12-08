import type { State } from "@/lib/api";

const WORD: Record<State, string> = { ok: "Holding", warning: "Watch", broken: "Broken" };

/** State is never color alone: a glyph and a word travel with the color. */
export function StateMark({ state, label, className = "" }: { state: State; label?: string; className?: string }) {
  return (
    <span className={`state ${className}`} data-state={state}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        {state === "ok" && <path d="M2 6.5l2.6 2.6L10 3.4" />}
        {state === "warning" && <path d="M6 2.2v4.6M6 9.4v.2" />}
        {state === "broken" && <path d="M2.6 2.6l6.8 6.8M9.4 2.6L2.6 9.4" />}
      </svg>
      {label ?? WORD[state]}
    </span>
  );
}
