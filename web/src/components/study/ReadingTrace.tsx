"use client";

import { useEffect, useState } from "react";
import styles from "./ReadingTrace.module.css";

const STAGES = [
  { at: 0, text: "Reading the protocol" },
  { at: 5000, text: "Finding assumptions" },
  { at: 12000, text: "Still reading. Long protocols take a little longer" },
];

const PERIOD = 160;
const REPEATS = 8;
const PEN_X = 560;
// One beat of the trace: hold, spike up through the thresholds, dip, hold.
const TRACE = "M0 90" + "h72 l8 -42 l10 80 l8 -38 h62".repeat(REPEATS);

/** A strip chart reading the document while the model works. Static frame under reduced motion. */
export function ReadingTrace() {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const timers = STAGES.slice(1).map((s, i) => window.setTimeout(() => setStage(i + 1), s.at));
    return () => timers.forEach(window.clearTimeout);
  }, []);

  return (
    <div className="sheet p-4 sm:p-5">
      <div className={`paper ${styles.strip}`} aria-hidden="true">
        <svg viewBox="0 0 640 140" preserveAspectRatio="none" className={styles.svg}>
          <defs>
            <clipPath id="trace-clip"><rect x="0" y="0" width={PEN_X} height="140" /></clipPath>
          </defs>
          {[34, 62, 116].map((y, i) => (
            <g key={y} className={styles.threshold} style={{ animationDelay: `${0.5 + i * 1.6}s` }}>
              <line x1="0" x2="640" y1={y} y2={y} stroke="currentColor" strokeWidth="1" strokeDasharray="5 4" />
              <text x="8" y={y - 5} className={styles.tag}>A{i + 1}</text>
            </g>
          ))}
          <g clipPath="url(#trace-clip)">
            <path d={TRACE} className={styles.trace} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" style={{ ["--period" as string]: `${PERIOD}px` }} />
          </g>
          <line x1={PEN_X} x2={PEN_X} y1="0" y2="140" stroke="currentColor" strokeWidth="2" />
          <path d={`M${PEN_X - 6} 0h12l-6 9z`} fill="currentColor" />
        </svg>
      </div>
      <p role="status" aria-live="polite" className="mono mt-4! flex items-center gap-2 text-[0.8125rem]">
        <span className="live-dot" aria-hidden="true" style={{ background: "var(--c-fg)" }} />
        {STAGES[stage].text}
      </p>
      <p className="muted mt-1! text-[0.8125rem]">This takes 4 to 15 seconds. Your text stays on this page.</p>
    </div>
  );
}
