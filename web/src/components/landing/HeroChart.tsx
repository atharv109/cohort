import type { CSSProperties } from "react";
import { StateMark } from "@/components/ui/StateMark";
import { hero } from "@/data/site";
import {
  H, K_BREACH, K_MAX, K_MIN, T_POSTER, TW, V, W, X_PEN,
  clockAt, laneCfg, penY, rulePath, tickPath, tracePath, xAt, type LaneId,
} from "./chart-data";

const ids: LaneId[] = ["a1", "a2", "a3"];

/**
 * The signature: a strip chart. Server-rendered at its poster frame (the breach, printed), so the
 * first paint and reduced motion already show the best frame. The client driver (hero-driver.ts)
 * only moves the paper, the pen and the state flags.
 */
export function HeroChart() {
  const rules = rulePath();
  const minor = tickPath(1);
  const major = tickPath(6);
  return (
    <div className="ld-chart" data-hero-chart role="group" aria-label={hero.chartLabel}>
      <div className="ld-chart__cap">
        <span className="mono-s">{hero.caption}</span>
        <span className="mono-s ld-chart__clock">
          <span className="live-dot" aria-hidden="true" />
          <span data-clock>{clockAt(T_POSTER)}</span>
        </span>
      </div>

      {ids.map((id, i) => {
        const cfg = laneCfg[id];
        const lane = hero.lanes[i];
        const broken = id === "a3";
        const y = penY(id, T_POSTER);
        return (
          <div
            key={id}
            className="ld-lane"
            data-lane={id}
            data-state={broken ? "broken" : "ok"}
            style={{ "--thr": (cfg.thr / H) * 100 } as CSSProperties}
          >
            <div className="ld-lane__label">
              <div className="ld-lane__txt">
                <p className="ld-lane__title">
                  <span className="mono">{lane.id}</span> {lane.name}
                </p>
                <p className="mono-s muted">{lane.what}</p>
                <StateMark state="ok" label={hero.states.ok} className="ld-st ld-st--ok" />
                <StateMark state="broken" label={hero.states.broken} className="ld-st ld-st--broken" />
              </div>
            </div>
            <div className="ld-lane__plot">
              <div className="ld-clip" data-fade>
                <div className="ld-paper" data-paper style={{ width: `${(TW / W) * 100}%`, transform: `translate3d(${((-V * T_POSTER) / TW) * 100}%,0,0)` }}>
                  <svg className="ld-svg" viewBox={`0 0 ${TW} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
                    <path className="ld-vt" d={minor} />
                    <path className="ld-vt ld-vt--major" d={major} />
                    <path className="ld-trace" d={tracePath(id, K_MIN, broken ? K_BREACH : K_MAX)} />
                    {broken && (
                      <>
                        <rect className="ld-wash" x={xAt(K_BREACH)} y="0" width={TW} height={H} />
                        <path className="ld-trace ld-trace--breach" d={tracePath(id, K_BREACH, K_MAX)} />
                        <path className="ld-mark" data-mark d={`M${xAt(K_BREACH)} 0V${H}`} />
                      </>
                    )}
                  </svg>
                </div>
              </div>
              <svg className="ld-svg ld-over" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
                <path className="ld-rule" d={rules} />
                <line className="ld-now" x1={X_PEN} x2={X_PEN} y1="0" y2={H} />
                <line className="ld-thr" x1="0" x2={W} y1={cfg.thr} y2={cfg.thr} />
              </svg>
              {/* The pen is its own compositor layer, moved by transform only (no SVG repaint per frame). */}
              <div className="ld-pencol" data-pen aria-hidden="true" style={{ transform: `translate3d(0, ${((y / H) * 100).toFixed(3)}%, 0)` }}>
                <span className="ld-pendot" style={{ left: `${(X_PEN / W) * 100}%` }} />
              </div>
            </div>
          </div>
        );
      })}

      <div className="ld-slot">
        <div className="slip ld-slip" data-slip data-state="broken">
          <StateMark state="broken" label={hero.slipLabel} />
          <p className="ld-slip__head">{hero.slip.head}</p>
          <p className="ld-slip__body">{hero.slip.body}</p>
        </div>
        <div className="ld-idle" data-idle style={{ visibility: "hidden", opacity: 0 }}>
          <StateMark state="ok" label={hero.states.ok} />
          <span>{hero.idle}</span>
        </div>
      </div>
    </div>
  );
}
