import type { StepId } from "./types";

const STEPS = [
  { id: 1 as const, label: "Study" },
  { id: 2 as const, label: "Protocol" },
  { id: 3 as const, label: "Review" },
];

/** Three channels on one strip. Done steps can be revisited; later ones unlock as work completes. */
export function StepIndicator({ step, reached, onGo }: { step: StepId; reached: StepId; onGo: (s: StepId) => void }) {
  return (
    <nav aria-label="Progress">
      <ol className="grid grid-cols-3 gap-0 border-y border-line">
        {STEPS.map((s) => {
          const current = s.id === step;
          const enabled = s.id <= reached;
          const done = s.id < reached;
          return (
            <li key={s.id} className="border-l border-line first:border-l-0">
              <button
                type="button"
                disabled={!enabled}
                aria-current={current ? "step" : undefined}
                onClick={() => onGo(s.id)}
                className="relative flex min-h-[56px] w-full items-center gap-2 px-3 text-left disabled:cursor-not-allowed sm:gap-3 sm:px-4"
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 h-[3px] ${current ? "bg-ink" : done ? "bg-ok" : "bg-transparent"}`}
                />
                <span className={`mono-s ${current ? "text-ink" : "text-muted"}`} aria-hidden="true">
                  {done ? "✓" : `0${s.id}`}
                </span>
                <span className={`text-[0.9375rem] ${current ? "font-medium text-ink" : enabled ? "text-ink" : "text-muted"}`}>
                  <span className="sr-only">{`Step ${s.id} of 3: `}</span>
                  {s.label}
                  <span className="sr-only">{done ? ", done" : current ? ", current" : enabled ? "" : ", not available yet"}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
