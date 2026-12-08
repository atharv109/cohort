import Link from "next/link";
import { StateMark } from "@/components/ui/StateMark";
import { exportSec, nav } from "@/data/site";
import { signInAttrs, signInHref } from "@/lib/authLinks";

export function ExportSection() {
  return (
    <section className="ld-section" id="export" aria-labelledby="export-title">
      <div className="ld-wrap ld-grid">
        <p className="ld-margin mono-s">{exportSec.label}</p>
        <div className="ld-body">
          <h2 id="export-title" className="ld-h2 display" data-split="lines">{exportSec.heading}</h2>

          <div className="ld-facts" data-reveal="up">
            {exportSec.facts.map((f) => (
              <div key={f.title}>
                <h3 className="ld-h3">{f.title}</h3>
                <p>{f.text}</p>
              </div>
            ))}
          </div>

          <div className="sheet ld-log" data-reveal="up">
            <table>
              <caption className="mono-s muted">{exportSec.logCaption}</caption>
              <thead>
                <tr>
                  {exportSec.logHead.map((h) => (
                    <th key={h} scope="col" className="mono-s">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {exportSec.log.map((r) => (
                  <tr key={r.time}>
                    <td className="mono-s">{r.time}</td>
                    <td className="mono-s">{r.id}</td>
                    <td>{r.what}</td>
                    <td>
                      <StateMark
                        state={r.open ? "broken" : "ok"}
                        label={r.open ? exportSec.status.open : exportSec.status.resolved}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ld-cta">
            <h2 className="ld-cta__title display" data-split="lines">{exportSec.ctaHeading}</h2>
            <p className="ld-intro">{exportSec.ctaText}</p>
            <div className="ld-cta__row">
              <Link href="/dashboard" className="btn">
                {nav.cta} <span className="arrow" aria-hidden="true">{"→"}</span>
              </Link>
              <a href={signInHref} {...signInAttrs} className="btn btn--ghost">{nav.signIn}</a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
