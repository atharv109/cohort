import type { MyReading } from "@/lib/api";

const THRESHOLD = 0.006;
const W = 350;
const H = 150;
const PAD = { l: 46, r: 8, t: 10, b: 20 };
const WINDOW_MS = 60_000;

/** The last minute of this phone's own motion, drawn like a strip chart. */
export function OwnChart({ data }: { data: MyReading[] }) {
  const pts = data
    .filter((r) => r.source === "phone" && r.mag_std != null)
    .map((r) => ({ t: new Date(r.time).getTime(), v: r.mag_std as number }));
  const end = pts.length ? pts[pts.length - 1].t : 0;
  const recent = pts.filter((p) => p.t > end - WINDOW_MS);

  const top = Math.max(0.012, Math.ceil((Math.max(0, ...recent.map((p) => p.v)) * 1.15) / 0.005) * 0.005);
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (t: number) => PAD.l + ((t - (end - WINDOW_MS)) / WINDOW_MS) * iw;
  const y = (v: number) => PAD.t + ih - (Math.min(v, top) / top) * ih;
  const path = recent.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");

  const last = recent.length ? recent[recent.length - 1].v : null;
  const under = recent.filter((p) => p.v < THRESHOLD).length;
  const summary = recent.length
    ? `Last minute: ${recent.length} readings. Your latest motion reading is ${last!.toFixed(3)} g, which is ${last! < THRESHOLD ? "under" : "over"} the still threshold of ${THRESHOLD} g. ${under} of ${recent.length} readings were under it.`
    : "No readings yet. Start streaming and your line appears here.";

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={summary}>
        <defs>
          <pattern id="own-grid" width="14" height="14" patternUnits="userSpaceOnUse">
            <path d="M14 0H0V14" fill="none" stroke="var(--c-grid)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x={PAD.l} y={PAD.t} width={iw} height={ih} fill="var(--c-bg)" />
        <rect x={PAD.l} y={PAD.t} width={iw} height={ih} fill="url(#own-grid)" />
        <rect x={PAD.l} y={PAD.t} width={iw} height={ih} fill="none" stroke="var(--c-line)" />
        <line x1={PAD.l} x2={W - PAD.r} y1={y(THRESHOLD)} y2={y(THRESHOLD)} stroke="var(--c-breach)" strokeWidth="1.5" strokeDasharray="5 4" />
        <text x={PAD.l + 5} y={y(THRESHOLD) - 5} textAnchor="start" fontSize="11" fill="var(--c-breach)" style={{ fontFamily: "var(--f-mono)" }}>
          still threshold
        </text>
        {path && <path d={path} fill="none" stroke="var(--c-fg)" strokeWidth="2" strokeLinejoin="round" />}
        {recent.length > 0 && <circle cx={x(end)} cy={y(last!)} r="3.5" fill="var(--c-fg)" />}
        <g fontSize="11" fill="var(--c-muted)" style={{ fontFamily: "var(--f-mono)" }}>
          <text x={PAD.l - 5} y={PAD.t + 8} textAnchor="end">{top.toFixed(3)}</text>
          <text x={PAD.l - 5} y={PAD.t + ih} textAnchor="end">0</text>
          <text x={PAD.l} y={H - 5}>60 s ago</text>
          <text x={W - PAD.r} y={H - 5} textAnchor="end">now</text>
        </g>
      </svg>
      <figcaption className="mt-3! text-[0.9375rem] muted">
        If the line stays under the dashed line for 60 seconds the study treats it as non-wear.
      </figcaption>
      <p className="mono-s mt-2!" aria-live="off">{summary}</p>
    </figure>
  );
}
