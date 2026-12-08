"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  answerCheckin, clearDevice, getCheckin, loadDevice, myData, withdraw,
  type Checkin, type MyReading, type StoredDevice,
} from "@/lib/api";
import {
  readSimMode, requestMotionPermission, startStreaming,
  type Flow, type SimMode, type StreamStats,
} from "@/lib/streaming";
import { CheckinCard } from "./CheckinCard";
import { OwnChart } from "./OwnChart";
import { WithdrawDialog } from "./WithdrawDialog";

type Run = "idle" | Flow;
type Problem = "denied" | "unsupported" | "nosensor";

const PROBLEMS: Record<Problem, { title: string; body: string }> = {
  unsupported: {
    title: "This device does not report motion",
    body: "Open this page on a phone to take part. A laptop or desktop cannot send the motion summary.",
  },
  denied: {
    title: "Motion access was not allowed",
    body: "On iPhone, open Settings, then Safari, and turn on Motion & Orientation Access. Reload this page and tap Start streaming again.",
  },
  nosensor: {
    title: "No motion data is arriving",
    body: "Use a phone, and check that motion access is on (on iPhone: Settings, Safari, Motion & Orientation Access). The page must be opened from a secure https link.",
  },
};

const STATUS: Record<"idle" | "streaming" | "paused" | "withdrawn", string> = {
  idle: "Not started",
  streaming: "Streaming",
  paused: "Paused: keep this page open",
  withdrawn: "Withdrawn",
};

const noopSubscribe = () => () => {};
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function StreamPage() {
  // Browser-only values: undefined on the server and during hydration, then read once.
  const rawDevice = useSyncExternalStore(noopSubscribe, () => JSON.stringify(loadDevice()), () => undefined);
  const device: StoredDevice | null | undefined = useMemo(
    () => (rawDevice === undefined ? undefined : (JSON.parse(rawDevice) as StoredDevice | null)),
    [rawDevice],
  );
  const sim: SimMode | null = useSyncExternalStore(noopSubscribe, () => readSimMode(window.location.search), () => null);
  const [run, setRun] = useState<Run>("idle");
  const [stats, setStats] = useState<StreamStats>({ sent: 0, failed: 0, lastSentAt: null, connection: "ok" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [withdrawn, setWithdrawn] = useState(false);
  const [data, setData] = useState<MyReading[]>([]);
  const [checkin, setCheckin] = useState<Checkin | null>(null);
  const [thanks, setThanks] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const answered = useRef(new Set<number>());
  const fetching = useRef(false);

  useEffect(() => () => stopRef.current?.(), []);

  const token = device?.token;

  const endWithdrawn = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    clearDevice();
    setRun("idle");
    setCheckin(null);
    setWithdrawn(true);
  }, []);

  const refreshCheckin = useCallback(async () => {
    if (!token || fetching.current) return;
    fetching.current = true;
    try {
      const c = await getCheckin(token);
      if (c && !answered.current.has(c.id)) {
        setCheckin((prev) => (prev?.id === c.id ? prev : c));
        setThanks(false);
      }
    } catch { /* the next poll retries */ } finally {
      fetching.current = false;
    }
  }, [token]);

  // Own data every 5 s, check-in every 10 s.
  useEffect(() => {
    if (!token || withdrawn) return;
    let live = true;
    const pullData = () => myData(token).then((d) => live && setData(d)).catch(() => {});
    void pullData();
    const first = setTimeout(() => void refreshCheckin(), 0);
    const a = setInterval(pullData, 5000);
    const b = setInterval(() => void refreshCheckin(), 10000);
    return () => { live = false; clearTimeout(first); clearInterval(a); clearInterval(b); };
  }, [token, withdrawn, refreshCheckin]);

  async function onStart() {
    if (!token) return;
    setProblem(null);
    if (!sim) {
      const perm = await requestMotionPermission(); // must be the first await in the click handler (iOS)
      if (perm !== "granted") { setProblem(perm); return; }
    }
    stopRef.current?.();
    stopRef.current = startStreaming(
      token,
      {
        onStats: setStats,
        onFlow: setRun,
        onCheckinPending: () => void refreshCheckin(),
        onWithdrawn: endWithdrawn,
        onNoSensor: () => { stopRef.current = null; setRun("idle"); setProblem("nosensor"); },
      },
      sim,
    );
  }

  function onStop() {
    stopRef.current?.();
    stopRef.current = null;
    setRun("idle");
  }

  async function onWithdraw() {
    if (!token) return;
    await withdraw(token);
    endWithdrawn();
  }

  async function onAnswer(answer: string) {
    if (!token || !checkin) return;
    await answerCheckin(token, checkin.id, answer);
    answered.current.add(checkin.id);
    setCheckin(null);
    setThanks(true);
    setTimeout(() => setThanks(false), 6000);
  }

  if (device === undefined) {
    return <div aria-busy="true"><p className="mono-s muted">Loading</p><div className="sheet mt-3! h-56" /></div>;
  }

  if (withdrawn) {
    return (
      <section className="print-in" aria-labelledby="done-h">
        <p className="mono-s uppercase tracking-wider muted">Status</p>
        <h1 id="done-h" className="mt-2! text-4xl! font-semibold! leading-[1.02] tracking-[-0.03em]">You have withdrawn</h1>
        <p className="mt-4! text-lg">
          We have stopped collecting data from this phone. Thank you for your time. You can close this page.
        </p>
        <p className="mt-3! muted">To take part again, scan the study QR code.</p>
      </section>
    );
  }

  if (!device) {
    return (
      <section className="print-in" aria-labelledby="join-h">
        <p className="mono-s uppercase tracking-wider muted">Status</p>
        <h1 id="join-h" className="mt-2! text-4xl! font-semibold! leading-[1.02] tracking-[-0.03em]">Join first</h1>
        <p className="mt-4! text-lg">
          This phone has not joined a study yet. Scan the study QR code with your camera, read the short consent
          page, and tap Start.
        </p>
        <p className="mt-3! muted">
          Already scanned? Open the link from the QR code again. If you have a join code, the page is <span className="mono">/join/CODE</span>.
        </p>
      </section>
    );
  }

  const status = run === "idle" ? STATUS.idle : STATUS[run];

  return (
    <div className="flex flex-col gap-5">
      <div aria-live="polite" className="sr-only">
        {checkin ? "A question from the study has arrived at the top of the page." : thanks ? "Thanks, noted." : ""}
      </div>

      {checkin && <CheckinCard key={checkin.id} checkin={checkin} onAnswer={onAnswer} />}
      {thanks && <p role="status" className="print-in sheet p-4 font-medium">Thanks, noted.</p>}

      <section className="sheet p-5" aria-labelledby="status-h">
        <p className="mono-s uppercase tracking-wider muted">Status</p>
        <div className="mt-2! flex items-center gap-3">
          {run === "streaming" && <span className="live-dot shrink-0" aria-hidden="true" />}
          <h1 id="status-h" className="text-[2rem]! font-semibold! leading-[1.05] tracking-[-0.03em]">{status}</h1>
        </div>
        {stats.connection === "retrying" && run !== "idle" && (
          <p role="status" className="mt-3! border-l-2 border-breach pl-3 text-breach">Connection lost, retrying</p>
        )}
        <p className="mono-s mt-4! muted">
          <span className="text-ink">{device.label}</span> · group {device.group} · {stats.sent} readings sent · last sent{" "}
          {stats.lastSentAt ? clock(stats.lastSentAt) : "none yet"}
        </p>
        {sim && run !== "idle" && <p className="mono-s mt-2!"><span className="sheet inline-block px-2 py-0.5">Simulated motion: {sim}</span></p>}
      </section>

      {problem && (
        <section role="alert" className="sheet border-l-2 p-4">
          <h2 className="font-semibold!">{PROBLEMS[problem].title}</h2>
          <p className="mt-1.5!">{PROBLEMS[problem].body}</p>
        </section>
      )}

      <div>
        {run === "idle" ? (
          <button type="button" className="btn min-h-14 w-full text-lg" onClick={() => void onStart()}>
            Start streaming <span className="arrow" aria-hidden="true">→</span>
          </button>
        ) : (
          <button type="button" className="btn btn--ghost min-h-14 w-full text-lg" onClick={onStop}>Stop for now</button>
        )}
        <p className="mt-3! text-[0.9375rem] muted">
          Keep the screen on and this page open. Locking the phone pauses the data, and the study will see a gap.
        </p>
      </div>

      <section className="sheet p-4" aria-labelledby="own-h">
        <h2 id="own-h" className="mono-s uppercase tracking-wider muted">Your motion, last minute</h2>
        <div className="mt-3!"><OwnChart data={data} /></div>
      </section>

      <div className="pt-4">
        <WithdrawDialog onConfirm={onWithdraw} />
      </div>
    </div>
  );
}
