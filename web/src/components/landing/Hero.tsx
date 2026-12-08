import { Fragment, type CSSProperties } from "react";
import Link from "next/link";
import { hero, nav } from "@/data/site";
import { HeroChart } from "./HeroChart";

export function Hero() {
  return (
    <section className="ld-hero paper" aria-labelledby="hero-title">
      <div className="ld-wrap ld-hero__grid">
        <div className="ld-hero__copy">
          <h1 id="hero-title" className="ld-h1 display">
            {hero.lines.map((l, i) => (
              <Fragment key={l}>
                <span className="ld-h1__line">
                  <span style={{ "--i": i } as CSSProperties}>{l}</span>
                </span>{" "}
              </Fragment>
            ))}
          </h1>
          <p className="ld-hero__sub">{hero.sub}</p>
          <div className="ld-hero__cta">
            <Link href="/dashboard" className="btn">
              {nav.cta} <span className="arrow" aria-hidden="true">{"→"}</span>
            </Link>
            <a href="#streams" className="btn btn--ghost">{nav.skipSecondary}</a>
          </div>
        </div>
        <HeroChart />
      </div>
    </section>
  );
}
