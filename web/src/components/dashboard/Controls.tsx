"use client";
import { memo, useEffect, useRef, useState } from "react";
import { downloadCsv, injectDropout, resetInject, replayStudy } from "@/lib/api";
import { errorText } from "./format";
import { JoinDialog } from "./JoinDialog";

interface Props { studyId: string; studyName: string; joinCode: string | null; replay: boolean; allowInject: boolean; onChanged: () => void; onReplayChanged: () => void }

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "study";

export const Controls = memo(function Controls({ studyId, studyName, joinCode, replay, allowInject, onChanged, onReplayChanged }: Props) {
  const [qr, setQr] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"inject" | "reset" | "next" | "day1" | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  // A confirmation that nobody answers goes away.
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 8000);
    return () => clearTimeout(t);
  }, [confirming]);

  async function run(kind: "inject" | "reset" | "next" | "day1") {
    if (busy !== null) return;
    setBusy(kind);
    setConfirming(false);
    setNote(null);
    try {
      if (kind === "next" || kind === "day1") {
        const result = await replayStudy(studyId, kind === "next" ? "next" : "reset");
        setNote({ text: `Showing day ${result.day}.`, bad: false });
        onReplayChanged();
        return;
      }
      if (kind === "inject") await injectDropout(studyId, "B");
      else await resetInject(studyId);
      setNote({ text: kind === "inject" ? "Dropout spike injected in Group B. The checks update within a few seconds." : "Reset done. Stopped participants are back.", bad: false });
      onChanged();
    } catch (e) {
      const action = kind === "next" ? "advance day" : kind === "day1" ? "return to day 1" : kind;
      setNote({ text: `Could not ${action}: ${errorText(e)}`, bad: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        {replay && <>
          <button type="button" className="btn min-h-11" disabled={busy !== null} onClick={() => run("next")}>
            {busy === "next" ? "Advancing..." : "Next day"}
          </button>
          <button type="button" className="btn btn--ghost min-h-11" disabled={busy !== null} onClick={() => run("day1")}>
            {busy === "day1" ? "Resetting..." : "Back to day 1"}
          </button>
        </>}
        <button type="button" className="btn min-h-11 w-full lg:w-auto" disabled={!joinCode} onClick={() => setQr(true)}>Join by QR</button>
        <ExportMenu studyId={studyId} base={slug(studyName)} />
        {allowInject && <>
        <span className="mx-1! hidden h-8 w-px bg-ink/20 lg:block" aria-hidden="true" />
        {confirming ? (
          <>
            <button type="button" className="btn btn--breach col-span-2 lg:col-auto" onClick={() => run("inject")} autoFocus>Confirm: stop 6 in Group B</button>
            <button type="button" className="btn btn--ghost col-span-2 lg:col-auto" onClick={() => setConfirming(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" className="btn btn--breach col-span-2 lg:col-auto" disabled={busy !== null} onClick={() => setConfirming(true)}>
            {busy === "inject" ? "Injecting..." : "Inject: dropout spike in Group B"}
          </button>
        )}
        <button type="button" className="btn btn--ghost col-span-2 lg:col-auto" disabled={busy !== null} onClick={() => run("reset")}>
          {busy === "reset" ? "Resetting..." : "Reset"}
        </button>
        </>}
      </div>
      <p className={`mono-s mt-2! min-h-[1.4em] ${note?.bad ? "text-breach" : "muted"}`} role="status">{note?.text ?? ""}</p>
      <JoinDialog open={qr && !!joinCode} code={joinCode ?? ""} onClose={() => setQr(false)} />
    </div>
  );
});

function ExportMenu({ studyId, base }: { studyId: string; base: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  async function go(path: "export.csv" | "deviations.csv", file: string, label: string) {
    setBusy(label);
    setMsg(null);
    try {
      await downloadCsv(path, studyId, file);
      setMsg({ text: `${label} downloaded.`, bad: false });
    } catch (e) {
      setMsg({ text: `${label} failed: ${errorText(e)}`, bad: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={box} className="relative lg:inline-block">
      <button ref={trigger} type="button" className="btn btn--ghost min-h-11 w-full" aria-expanded={open} aria-controls="export-panel" onClick={() => setOpen((o) => !o)}>
        Export
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M1.5 3.5L5 7l3.5-3.5" /></svg>
      </button>
      {open && (
        <div id="export-panel" className="slip absolute left-0 top-full z-30 mt-2! w-[min(88vw,20rem)] p-2">
          <button type="button" className="draw block min-h-[44px] w-full px-2 text-left" disabled={busy !== null} onClick={() => go("export.csv", `${base}-dataset.csv`, "Dataset")} autoFocus>
            {busy === "Dataset" ? "Preparing dataset..." : "Download dataset (CSV)"}
          </button>
          <button type="button" className="draw block min-h-[44px] w-full px-2 text-left" disabled={busy !== null} onClick={() => go("deviations.csv", `${base}-deviation-log.csv`, "Deviation log")}>
            {busy === "Deviation log" ? "Preparing log..." : "Download deviation log (CSV)"}
          </button>
          <p className={`mono-s min-h-[1.4em] px-2 pt-1 ${msg?.bad ? "text-breach" : "muted"}`} role="status">{msg?.text ?? ""}</p>
        </div>
      )}
    </div>
  );
}
