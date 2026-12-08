import { StateMark } from "@/components/ui/StateMark";
import { protocol } from "@/data/site";

export function ProtocolSection() {
  return (
    <section className="ld-section" id="protocol" aria-labelledby="protocol-title">
      <div className="ld-wrap ld-grid">
        <p className="ld-margin mono-s">{protocol.label}</p>
        <div className="ld-body">
          <h2 id="protocol-title" className="ld-h2 display" data-split="lines">{protocol.heading}</h2>
          <p className="ld-intro" data-reveal="up">{protocol.intro}</p>

          <div className="ld-split" data-protocol>
            <div className="sheet ld-doc">
              <p className="mono-s muted ld-doc__label">{protocol.docLabel}</p>
              <p className="ld-doc__text">
                {protocol.parts.map((p, i) =>
                  "n" in p ? (
                    <span key={i} className="ld-assume" data-assume={p.n}>
                      <span className="ld-chip mono">A{p.n}</span>
                      {p.text}
                    </span>
                  ) : (
                    <span key={i}>{p.text}</span>
                  ),
                )}
              </p>
            </div>

            <div className="sheet ld-lines">
              <p className="mono-s muted ld-doc__label">{protocol.listLabel}</p>
              <ul className="ld-lines__list">
                {protocol.list.map((a, i) => (
                  <li key={a.id} className="ld-lrow">
                    <div className="ld-lrow__top">
                      <p><span className="mono-s">{a.id}</span> {a.name}</p>
                      <StateMark state="ok" label={protocol.approved} />
                    </div>
                    <div className="ld-line" data-line={i + 1} aria-hidden="true" />
                  </li>
                ))}
              </ul>
              <p className="ld-pending">
                <StateMark state="warning" label={protocol.pendingState} />
                <span>{protocol.pending}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
