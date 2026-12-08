// Deterministic data for the hero strip chart. Used by the server-rendered chart (poster frame)
// and by the client driver (pen position), so both always agree. Pure arithmetic only.
export const W = 600; // lane viewBox width
export const H = 140; // lane viewBox height
export const V = 60; // paper speed, viewBox units per second
export const X_PEN = 500; // the fixed pen sits here
export const PER_SEC = 3; // one sample every 5 simulated seconds = three per real second
export const STEP = V / PER_SEC; // 20 units between samples
export const K_MIN = -25;
export const K_MAX = 52;
export const T_BREACH = 9; // paper time when the A3 trace crosses its line
export const K_BREACH = T_BREACH * PER_SEC;
export const T_POSTER = 10.7; // the static poster frame: just after the slip printed
export const T_END = 14.7; // then a calm reset

export type LaneId = "a1" | "a2" | "a3";
type Key = readonly [number, number];

export const laneCfg: Record<LaneId, { thr: number; keys: readonly Key[]; seed: number }> = {
  // value above the line is healthy (y below thr)
  a1: { thr: 70, seed: 3, keys: [[-9, 48], [0, 50], [4, 54], [5, 63], [6.3, 54], [10, 50], [17, 49]] },
  // gap under the line is healthy (y below... larger y than thr)
  a2: { thr: 60, seed: 7, keys: [[-9, 104], [0, 100], [7, 92], [12, 88], [17, 86]] },
  a3: { thr: 70, seed: 11, keys: [[-9, 44], [2, 45], [9, 70], [17, 94]] },
};

function noise(k: number, seed: number) {
  let h = Math.imul((k + 100) ^ Math.imul(seed, 374761393), 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return ((h >>> 0) % 2001) / 1000 - 1; // -1..1
}

function curve(keys: readonly Key[], s: number) {
  if (s <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (s <= keys[i][0]) {
      const [s0, y0] = keys[i - 1];
      const [s1, y1] = keys[i];
      return y0 + ((y1 - y0) * (s - s0)) / (s1 - s0);
    }
  }
  return keys[keys.length - 1][1];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Trace height (viewBox units) at sample k of a lane. */
export function laneY(id: LaneId, k: number) {
  const c = laneCfg[id];
  const s = k / PER_SEC;
  let amp = 3.4;
  if (id === "a3") amp = 3.4 * Math.min(1, Math.abs(s - T_BREACH) / 1.5); // no wobble at the crossing
  return r1(curve(c.keys, s) + noise(k, c.seed) * amp);
}

export const xAt = (k: number) => X_PEN + STEP * k;
export const TW = X_PEN + STEP * K_MAX; // width of the whole paper strip (xAt(K_MIN) is 0)

/** Pen height at paper time t (interpolated between samples, same polyline as the drawn path). */
export function penY(id: LaneId, t: number) {
  const k = t * PER_SEC;
  const k0 = Math.floor(k);
  const f = k - k0;
  return laneY(id, k0) * (1 - f) + laneY(id, k0 + 1) * f;
}

export function tracePath(id: LaneId, k0 = K_MIN, k1 = K_MAX) {
  let d = "";
  for (let k = k0; k <= k1; k++) d += `${k === k0 ? "M" : "L"}${xAt(k)} ${laneY(id, k)}`;
  return d;
}

export function tickPath(every: number, offset = 0) {
  let d = "";
  for (let k = K_MIN; k <= K_MAX; k++) if ((k - offset) % every === 0) d += `M${xAt(k)} 0V${H}`;
  return d;
}

export function rulePath() {
  let d = "";
  for (let y = 20; y < H; y += 20) d += `M0 ${y}H${W}`;
  return d;
}

/** Simulated study clock: 13:59:45 at t=0, 15 simulated seconds per real second, steps of 5. */
export function clockAt(t: number) {
  const secs = 13 * 3600 + 59 * 60 + 45 + Math.floor(t * PER_SEC + 1e-6) * 5;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(secs / 3600) % 24)}:${p(Math.floor(secs / 60) % 60)}:${p(secs % 60)}`;
}

/** A noisy polyline from (x0,y0) to (x1,y1), exact at both ends. Used by the static channel strips. */
export function drift(x0: number, x1: number, y0: number, y1: number, amp: number, seed: number, step = 10) {
  let d = `M${x0} ${y0}`;
  const n = Math.max(1, Math.round((x1 - x0) / step));
  for (let i = 1; i < n; i++) {
    const f = i / n;
    d += `L${r1(x0 + (x1 - x0) * f)} ${r1(y0 + (y1 - y0) * f + noise(i + Math.round(x0), seed) * amp)}`;
  }
  return d + `L${x1} ${y1}`;
}
