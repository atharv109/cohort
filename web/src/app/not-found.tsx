import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { notFound } from "@/data/site";
import "@/components/landing/landing.css";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

// The pen is off the paper: the trace runs flat, climbs, and leaves the chart.
export default function NotFound() {
  return (
    <div className="ld-404 paper">
      <header className="ld-header">
        <div className="ld-wrap ld-header__in">
          <Wordmark className="text-lg" />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="ld-404__main">
        <div className="ld-wrap ld-404__grid">
          <div>
            <p className="mono-s muted">{notFound.code}</p>
            <h1 className="ld-h1 ld-404__h1 display">{notFound.heading}</h1>
            <p className="ld-hero__sub">{notFound.text}</p>
            <div className="ld-hero__cta">
              <Link href="/" className="btn">{notFound.back}</Link>
            </div>
          </div>
          <div className="sheet ld-404__chart" role="img" aria-label={notFound.label}>
            <svg className="ld-svg" viewBox="0 0 600 240" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <path className="ld-rule" d="M0 40H600M0 80H600M0 120H600M0 160H600M0 200H600" />
              <path className="ld-trace" d="M0 150H150l6-4 8 6 8-6 8 6 8-6 8 4H330l60-70 70-95" />
              <line className="ld-thr" x1="0" x2="600" y1="110" y2="110" />
            </svg>
            <span className="ld-404__pen" aria-hidden="true" />
          </div>
        </div>
      </main>
    </div>
  );
}
