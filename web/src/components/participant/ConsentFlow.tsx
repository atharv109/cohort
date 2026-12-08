"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { ApiError, joinInfo, joinStudy, loadDevice, saveDevice } from "@/lib/api";

type Phase =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "error"; message: string }
  | { kind: "ready"; name: string };

const POINTS: { label: string; body: string }[] = [
  {
    label: "What we collect",
    body: "Once per second, a short summary of how much this phone moves. Never the raw sensor trace. If you wear a paired wristband, we also record whether it touches your skin and a heart rate. That heart rate is not medical grade.",
  },
  {
    label: "What we do not collect",
    body: "No name, no email, no location, no camera and no microphone.",
  },
  {
    label: "Who sees it",
    body: "Only you see your own data, on the next page. The researcher sees a participant label only, like P31.",
  },
  {
    label: "Keep this page open",
    body: "This is required. Locking the phone or switching apps pauses the data, and the study will see a gap.",
  },
  {
    label: "Leaving",
    body: "Tap Withdraw on the streaming page at any time. We stop collecting from this phone straight away.",
  },
];

export function ConsentFlow({ code }: { code: string }) {
  const router = useRouter();
  const checkId = useId();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const shown = code.toUpperCase();
  // This phone's saved label if it already joined this code; empty on the server and before hydration.
  const joined = useSyncExternalStore(
    () => () => {},
    () => { const d = loadDevice(); return d && d.code.toUpperCase() === shown ? d.label : ""; },
    () => "",
  );

  useEffect(() => {
    let live = true;
    joinInfo(code)
      .then((r) => live && setPhase({ kind: "ready", name: r.name }))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) setPhase({ kind: "invalid" });
        else setPhase({ kind: "error", message: "We could not reach the study. Check your connection and try again." });
      });
    return () => { live = false; };
  }, [code, attempt]);

  async function start() {
    setBusy(true);
    setJoinError(null);
    try {
      const r = await joinStudy(code);
      saveDevice({ token: r.device_token, label: r.label, group: r.group, code: shown });
      router.push("/p");
    } catch (e) {
      setJoinError(e instanceof ApiError && e.status === 404
        ? "This join code is no longer valid. Rescan the QR code."
        : "That did not go through. Nothing was recorded. Please try again.");
      setBusy(false);
    }
  }

  if (phase.kind === "loading") {
    return (
      <div aria-busy="true" aria-live="polite">
        <p className="mono-s muted">Opening study</p>
        <div className="sheet mt-3! h-64" />
      </div>
    );
  }

  if (phase.kind === "invalid") {
    return (
      <section className="print-in" aria-labelledby="invalid-h">
        <p className="mono-s muted">Join code</p>
        <p className="mono mt-1! break-all text-4xl font-medium tracking-tight">{shown}</p>
        <h1 id="invalid-h" className="mt-6! text-3xl! font-semibold! tracking-tight">This join code is not valid</h1>
        <p className="mt-3! muted">
          The code may have been typed wrong, or the study has ended. Rescan the QR code you were shown, or ask the
          researcher for a fresh one.
        </p>
      </section>
    );
  }

  if (phase.kind === "error") {
    return (
      <section className="print-in" role="alert">
        <h1 className="text-3xl! font-semibold! tracking-tight">Could not open this study</h1>
        <p className="mt-3! muted">{phase.message}</p>
        <button type="button" className="btn mt-6! min-h-14 w-full text-lg" onClick={() => { setPhase({ kind: "loading" }); setAttempt((n) => n + 1); }}>
          Try again
        </button>
      </section>
    );
  }

  return (
    <div className="print-in">
      <p className="mono-s muted">Join code <span className="text-ink">{shown}</span></p>
      <h1 className="mt-2! text-4xl! font-semibold! leading-[1.02] tracking-[-0.03em]">{phase.name}</h1>

      {joined ? (
        <section className="sheet mt-6! p-5" aria-labelledby="already-h">
          <h2 id="already-h" className="text-xl! font-semibold!">You are already in as <span className="mono">{joined}</span></h2>
          <p className="mt-2! muted">This phone has already agreed to take part. Pick up where you left off.</p>
          <Link href="/p" className="btn mt-5! min-h-14 w-full text-lg">Continue <span className="arrow" aria-hidden="true">→</span></Link>
        </section>
      ) : (
        <>
          <p className="mt-4! text-lg">
            You are invited to take part in a research study. It takes one tap. Here is exactly what happens.
          </p>

          <dl className="sheet mt-6! divide-y divide-[var(--c-line)]">
            {POINTS.map((p) => (
              <div key={p.label} className="p-4">
                <dt className="mono-s uppercase tracking-wider muted">{p.label}</dt>
                <dd className="mt-1.5! text-[1.0625rem] leading-relaxed">{p.body}</dd>
              </div>
            ))}
          </dl>

          <form
            className="mt-6!"
            onSubmit={(e) => { e.preventDefault(); if (agreed && !busy) void start(); }}
          >
            <label htmlFor={checkId} className="sheet flex min-h-14 cursor-pointer items-start gap-3 p-4">
              <input
                id={checkId}
                type="checkbox"
                required
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5! size-6 shrink-0 cursor-pointer accent-[var(--c-fg)]"
              />
              <span className="text-lg font-medium leading-snug">I understand and agree to take part</span>
            </label>

            {joinError && <p role="alert" className="mt-4! border-l-2 border-breach pl-3 text-breach">{joinError}</p>}

            <button type="submit" className="btn mt-4! min-h-14 w-full text-lg" disabled={!agreed || busy}>
              {busy ? "Starting" : joinError ? "Try again" : "Start"}
              <span className="arrow" aria-hidden="true">→</span>
            </button>
            <p className="mono-s muted mt-3!">
              {agreed ? "Your group is assigned when you start." : "Tick the box above to enable Start."}
            </p>
          </form>
        </>
      )}
    </div>
  );
}
