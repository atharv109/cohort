// Phone motion streaming core. One summary per second goes to /ingest; raw samples never leave the phone.
import { ApiError, ingest } from "@/lib/api";

export type SimMode = "still" | "moving";
export type Connection = "ok" | "retrying";
export type Flow = "streaming" | "paused";

export interface StreamStats {
  sent: number;
  failed: number;
  lastSentAt: number | null;
  connection: Connection;
}

export interface StreamHandlers {
  onStats: (s: StreamStats) => void;
  /** streaming = readings are flowing; paused = page hidden or no sensor data lately. */
  onFlow: (f: Flow) => void;
  /** The server says a check-in is waiting. */
  onCheckinPending: () => void;
  /** The server refused with 403: the participant has withdrawn. */
  onWithdrawn: () => void;
  /** No motion events arrived at all after starting (desktop, or sensors blocked). */
  onNoSensor: () => void;
}

export type MotionPermission = "granted" | "denied" | "unsupported";

/** Call this first thing inside the click handler: iOS only asks when the call is in a user gesture. */
export async function requestMotionPermission(): Promise<MotionPermission> {
  if (typeof window === "undefined" || typeof DeviceMotionEvent === "undefined") return "unsupported";
  const dme = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<"granted" | "denied"> };
  if (typeof dme.requestPermission === "function") {
    try {
      return (await dme.requestPermission()) === "granted" ? "granted" : "denied";
    } catch {
      return "denied";
    }
  }
  return "granted";
}

export function readSimMode(search: string): SimMode | null {
  const v = new URLSearchParams(search).get("sim");
  return v === "still" || v === "moving" ? v : null;
}

const G = 9.81;
const NO_SENSOR_MS = 5000;

function gauss() {
  let u = 0;
  while (u === 0) u = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

/** Running mean and standard deviation, so the buffer never grows. */
class Buffer {
  n = 0;
  private mean = 0;
  private m2 = 0;
  add(x: number) {
    this.n += 1;
    const d = x - this.mean;
    this.mean += d / this.n;
    this.m2 += d * (x - this.mean);
  }
  take() {
    const out = { n: this.n, mag_mean: this.mean, mag_std: this.n > 1 ? Math.sqrt(this.m2 / (this.n - 1)) : 0 };
    this.n = 0; this.mean = 0; this.m2 = 0;
    return out;
  }
}

/** Starts streaming. Returns stop(), which removes every listener, timer and the wake lock. */
export function startStreaming(token: string, handlers: StreamHandlers, sim: SimMode | null = null): () => void {
  const buf = new Buffer();
  const stats: StreamStats = { sent: 0, failed: 0, lastSentAt: null, connection: "ok" };
  let stopped = false;
  let inFlight = false;
  let consecutiveFails = 0;
  let lastSampleAt = 0;
  let sawSample = false;
  let flow: Flow = "streaming";
  let wake: WakeLockSentinel | null = null;
  const startedAt = Date.now();

  const push = (g: number) => { buf.add(g); lastSampleAt = Date.now(); sawSample = true; };

  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    push(Math.hypot(a.x, a.y, a.z) / G);
  };

  let simTimer: ReturnType<typeof setInterval> | undefined;
  if (sim) {
    const sd = sim === "still" ? 0.002 : 0.04;
    simTimer = setInterval(() => push(1 + gauss() * sd), 20); // 50 Hz
  } else {
    window.addEventListener("devicemotion", onMotion);
  }

  const requestWake = async () => {
    try {
      if (stopped || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
      if (wake && !wake.released) return;
      wake = await navigator.wakeLock.request("screen");
    } catch { /* not allowed or not supported: the note on the page covers it */ }
  };
  const onVisibility = () => { void requestWake(); setFlow(); };
  document.addEventListener("visibilitychange", onVisibility);
  void requestWake();

  const emitStats = () => handlers.onStats({ ...stats });
  const setFlow = () => {
    const next: Flow = document.visibilityState === "hidden" || Date.now() - lastSampleAt > 3500 ? "paused" : "streaming";
    if (next !== flow) { flow = next; handlers.onFlow(next); }
  };

  const stop = () => {
    stopped = true;
    clearInterval(tick);
    if (simTimer) clearInterval(simTimer);
    window.removeEventListener("devicemotion", onMotion);
    document.removeEventListener("visibilitychange", onVisibility);
    void wake?.release().catch(() => {});
    wake = null;
  };

  const tick = setInterval(async () => {
    if (stopped) return;
    if (!sim && !sawSample && Date.now() - startedAt > NO_SENSOR_MS) {
      stop();
      handlers.onNoSensor();
      return;
    }
    setFlow();
    if (inFlight || buf.n === 0) return; // never overlap requests; skip empty seconds (locked screen, no sensor)
    inFlight = true;
    const body = buf.take();
    try {
      const res = await ingest(token, { source: "phone", ...body });
      if (stopped) return;
      stats.sent += 1;
      stats.lastSentAt = Date.now();
      consecutiveFails = 0;
      stats.connection = "ok";
      if (res.checkin_pending) handlers.onCheckinPending();
    } catch (err) {
      if (stopped) return;
      if (err instanceof ApiError && err.status === 403) {
        stop();
        handlers.onWithdrawn();
        return;
      }
      stats.failed += 1;
      consecutiveFails += 1;
      if (consecutiveFails >= 3) stats.connection = "retrying";
    } finally {
      inFlight = false;
      if (!stopped) emitStats();
    }
  }, 1000);

  handlers.onFlow("streaming");
  emitStats();
  return stop;
}
