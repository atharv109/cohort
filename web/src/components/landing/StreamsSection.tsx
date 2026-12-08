import type { ReactNode } from "react";
import { streams } from "@/data/site";
import { drift } from "./chart-data";

const rules = Array.from({ length: 4 }, (_, i) => `M0 ${(i + 1) * 30}H600`).join("");
const cols = Array.from({ length: 9 }, (_, i) => `M${(i + 1) * 60} 0V150`).join("");

function Plot({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg className="ld-svg" viewBox="0 0 600 150" preserveAspectRatio="none" role="img" aria-label={label} focusable="false">
      <path className="ld-rule" d={rules} />
      <path className="ld-vt" d={cols} />
      {children}
    </svg>
  );
}

function Note({ x, y, children, end, hot, mark, pin }: { x: number; y: number; children: ReactNode; end?: boolean; hot?: boolean; mark?: boolean; pin?: boolean }) {
  return (
    <span
      className={`ld-note mono-s${end ? " ld-note--end" : ""}${hot ? " ld-note--hot" : ""}`}
      style={{ left: `${(x / 600) * 100}%`, top: `${(y / 150) * 100}%` }}
      {...(mark ? { "data-print-mark": "" } : {})}
      {...(pin ? { "data-pin": "" } : {})}
    >
      {children}
    </span>
  );
}

function Frame({ i, bx, children }: { i: number; bx: number; children: ReactNode }) {
  const s = streams.strips[i];
  return (
    <article className="ld-strip" data-strip data-breach-at={bx}>
      <div className="ld-strip__copy">
        <h3 className="ld-h3">{s.title}</h3>
        <p>{s.text}</p>
        <p className="mono-s ld-fail">
          <span className="muted">{streams.failureLabel}</span> {s.failure}
        </p>
      </div>
      <div className="sheet ld-strip__chart">
        <div className="ld-strip__plot">
          <div className="ld-strip__wipe" data-wipe>
            {children}
          </div>
          <span className="ld-edge" data-wipe-pen aria-hidden="true" />
        </div>
      </div>
    </article>
  );
}

export function StreamsSection() {
  const n = streams.notes;
  return (
    <section className="ld-section" id="streams" aria-labelledby="streams-title">
      <div className="ld-wrap ld-grid">
        <p className="ld-margin mono-s">{streams.label}</p>
        <div className="ld-body">
          <h2 id="streams-title" className="ld-h2 display" data-split="lines">{streams.heading}</h2>
          <p className="ld-intro" data-reveal="up">{streams.intro}</p>

          <div className="ld-strips">
            <Frame i={0} bx={420}>
              <Plot label={`${streams.strips[0].title}: contact drops and non-wear fires`}>
                <path className="ld-trace" d={drift(0, 380, 38, 38, 2.2, 5) + "L384 118H420"} />
                <path className="ld-trace ld-trace--breach" d="M420 118H600" />
                <line className="ld-thr" x1="0" x2="600" y1="80" y2="80" />
                <path className="ld-mark" data-print-mark d="M420 0V150" />
              </Plot>
              <Note x={8} y={80 - 28}>{n.band.level}</Note>
              <Note x={392} y={24} pin>{n.band.lost}</Note>
              <Note x={428} y={80} hot mark pin>{n.band.fires}</Note>
            </Frame>

            <Frame i={1} bx={520}>
              <Plot label={`${streams.strips[1].title}: motion falls under the line for 60 seconds`}>
                <path className="ld-trace" d={drift(0, 146, 60, 62, 20, 9) + drift(146, 520, 142, 142, 0.7, 4).replace("M146 142", "L146 142")} />
                <path className="ld-trace ld-trace--breach" d="M520 142H600" />
                <line className="ld-thr" x1="0" x2="600" y1="122" y2="122" />
                <path className="ld-span" d="M146 92V104M146 98H520M520 92V104" />
                <path className="ld-mark" data-print-mark d="M520 0V150" />
              </Plot>
              <Note x={8} y={122 - 28}>{n.phone.limit}</Note>
              <Note x={333} y={98 - 28} pin>{n.phone.span}</Note>
              <Note x={512} y={26} end hot mark>{n.phone.fires}</Note>
            </Frame>

            <Frame i={2} bx={380}>
              <Plot label={`${streams.strips[2].title}: Group B falls more than 20 points below Group A`}>
                <path className="ld-trace ld-trace--a" d={drift(0, 600, 40, 38, 2, 1)} />
                <path className="ld-trace" d={drift(0, 380, 46, 84, 2, 2)} />
                <path className="ld-trace ld-trace--breach" d={drift(380, 600, 84, 126, 2, 3)} />
                <line className="ld-thr" x1="0" x2="600" y1="84" y2="84" />
                <path className="ld-span" d="M22 40H34M28 40V84M22 84H34" />
                <path className="ld-mark" data-print-mark d="M380 0V150" />
              </Plot>
              <Note x={40} y={62}>{n.group.gap}</Note>
              <Note x={596} y={40 - 30} end>{n.group.a}</Note>
              <Note x={596} y={126 + 6} end>{n.group.b}</Note>
              <Note x={388} y={52} hot mark pin>{n.group.fires}</Note>
            </Frame>
          </div>
        </div>
      </div>
    </section>
  );
}
