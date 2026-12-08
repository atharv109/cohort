"use client";
import { memo } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { clock, THRESHOLD, type Pt } from "./format";

const INK = "#0B1512";
const MUTED = "#52625C";
const BREACH = "#C4220C";
const GRID = "rgba(11, 21, 18, 0.1)";
const MARGIN = { top: 10, right: 30, bottom: 0, left: 0 };
const SKIN_MARGIN = { ...MARGIN, top: 4 };
const AXIS_W = 64;

export const MAIN_H = 236;
export const SKIN_H = 92;

export interface PlotProps {
  width: number; data: Pt[]; start: number; end: number; ticks: number[]; hasBpm: boolean; skins: number;
}

function SeriesPlot({ width, data, start, end, ticks, hasBpm, skins }: PlotProps) {
  const view = { data, start, end, ticks, hasBpm, skins };
  return (
    <>
    <ComposedChart width={width} height={MAIN_H} data={view.data} margin={MARGIN} syncId="strip">
      <CartesianGrid stroke={GRID} />
      <XAxis dataKey="t" type="number" scale="time" domain={[view.start, view.end]} ticks={view.ticks} height={view.skins > 0 ? 4 : 28} stroke={INK}
        tick={view.skins > 0 ? false : { fontFamily: "var(--f-mono)", fontSize: 11, fill: MUTED }}
        tickFormatter={(t: number) => clock(t)} />
      <YAxis
        yAxisId="mag" width={AXIS_W} stroke={INK} tickLine={false}
        domain={[0, (max: number) => Math.max(max * 1.15, THRESHOLD * 2)]}
        tick={{ fontFamily: "var(--f-mono)", fontSize: 11, fill: MUTED }}
        tickFormatter={(v: number) => `${v.toFixed(3)} g`}
      />
      {view.hasBpm && <YAxis yAxisId="bpm" orientation="right" hide domain={[(m: number) => m - 8, (m: number) => m + 8]} />}
      <ReferenceLine
        yAxisId="mag" y={THRESHOLD} stroke={BREACH} strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain"
        label={<ThresholdLabel />}
      />
      {view.hasBpm && (
        <Line yAxisId="bpm" dataKey="bpm" type="monotone" stroke={MUTED} strokeOpacity={0.55} strokeWidth={1} dot={false} activeDot={false} isAnimationActive={false} connectNulls={false} />
      )}
      <Line yAxisId="mag" dataKey="mag" type="linear" stroke={INK} strokeWidth={1.5} dot={false} activeDot={{ r: 3.5, fill: INK, stroke: INK }} isAnimationActive={false} connectNulls={false} />
      <Tooltip content={<ChartTip />} cursor={{ stroke: INK, strokeWidth: 1, strokeDasharray: "2 3" }} isAnimationActive={false} />
    </ComposedChart>

    {view.skins > 0 && <ComposedChart width={width} height={SKIN_H} data={view.data} margin={SKIN_MARGIN} syncId="strip" accessibilityLayer={false}>
      <CartesianGrid stroke={GRID} />
      <XAxis
        dataKey="t" type="number" scale="time" domain={[view.start, view.end]} ticks={view.ticks} stroke={INK} tickLine
        tick={{ fontFamily: "var(--f-mono)", fontSize: 11, fill: MUTED }}
        tickFormatter={(t: number) => clock(t)}
      />
      <YAxis
        width={AXIS_W} stroke={INK} tickLine={false} domain={[0, 1]} ticks={[0, 1]}
        tick={{ fontFamily: "var(--f-mono)", fontSize: 11, fill: MUTED }}
        tickFormatter={(v: number) => (v === 1 ? "on skin" : "off")}
      />
      <Area dataKey="skin" type="stepAfter" stroke={INK} strokeWidth={1.5} fill={INK} fillOpacity={0.14} isAnimationActive={false} connectNulls={false} dot={false} activeDot={false} />
      <Tooltip content={() => null} cursor={{ stroke: INK, strokeWidth: 1, strokeDasharray: "2 3" }} isAnimationActive={false} />
    </ComposedChart>}
    </>
  );
}

export default memo(SeriesPlot);

function ChartTip({ active, payload }: { active?: boolean; payload?: readonly { payload?: Pt }[] }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="slip px-3 py-2 mono-s" role="status">
      <p className="font-semibold">{clock(p.t)}</p>
      <p>mag_std {p.mag === null ? "none" : `${p.mag.toFixed(4)} g`}{p.mag !== null && p.mag < THRESHOLD ? " (below threshold)" : ""}</p>
      <p>skin {p.skin === null ? "no band" : p.skin ? "on" : "off"}</p>
      {p.bpm !== null && <p>bpm {Math.round(p.bpm)}</p>}
    </div>
  );
}

function ThresholdLabel({ viewBox }: { viewBox?: { x?: number; y?: number; width?: number } }) {
  if (!viewBox) return null;
  return (
    <text x={(viewBox.x ?? 0) + (viewBox.width ?? 0) - 4} y={(viewBox.y ?? 0) - 6} textAnchor="end" fill={BREACH} fontSize={11} fontFamily="var(--f-mono)">
      non-wear threshold 0.006 g
    </text>
  );
}
