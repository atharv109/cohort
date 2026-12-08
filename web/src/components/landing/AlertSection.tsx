import { StateMark } from "@/components/ui/StateMark";
import { alert } from "@/data/site";

export function AlertSection() {
  return (
    <section className="ld-section" id="alert" aria-labelledby="alert-title">
      <div className="ld-wrap ld-grid">
        <p className="ld-margin mono-s">{alert.label}</p>
        <div className="ld-body">
          <h2 id="alert-title" className="ld-h2 display" data-split="lines">{alert.heading}</h2>
          <p className="ld-intro" data-reveal="up">{alert.intro}</p>

          <article className="slip ld-alert" data-state="broken" data-alert>
            <header className="ld-alert__head">
              <StateMark state="broken" label={alert.slipLabel} />
              <h3 className="ld-alert__title">{alert.slipTitle}</h3>
              <p className="mono-s">{alert.slipSince}</p>
            </header>
            <dl className="ld-alert__rows">
              {alert.rows.map((r) => (
                <div key={r.k} className="ld-alert__row" data-row>
                  <dt className="mono-s">{r.k}</dt>
                  <dd>{r.v}</dd>
                </div>
              ))}
            </dl>
            <p className="mono-s muted ld-alert__note">{alert.note}</p>
          </article>
        </div>
      </div>
    </section>
  );
}
