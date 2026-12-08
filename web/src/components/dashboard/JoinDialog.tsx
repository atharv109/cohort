"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";

// qrcode.react is only fetched when the dialog is opened; the box keeps the square so nothing shifts.
const QrCode = dynamic(() => import("./QrCode"), { ssr: false, loading: () => <div className="aspect-square w-full" aria-hidden="true" /> });

/** Native <dialog>: focus is trapped, Escape closes, focus returns to the opener. Sized to read across a room. */
export function JoinDialog({ open, code, onClose }: { open: boolean; code: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const url = open ? `${window.location.origin}/join/${code}` : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="join-h"
      onClose={() => { setCopied("idle"); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}
      className="m-auto! max-h-[96dvh] w-[min(96vw,1040px)] overflow-auto border border-ink bg-paper p-0 text-ink backdrop:bg-ink/70"
    >
      {open && (
        <div className="p-5 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <h2 id="join-h" className="text-[length:var(--t-l)]! font-semibold! leading-none tracking-tight">Join this study</h2>
            <button type="button" className="btn btn--ghost" onClick={() => ref.current?.close()} autoFocus>Close</button>
          </div>
          <div className="mt-6! grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="mx-auto! w-full max-w-[min(100%,66dvh)] border border-ink bg-paper">
              <QrCode url={url} />
            </div>
            <div className="min-w-0">
              <p className="mono-s muted">Join code</p>
              <p className="mono text-[length:clamp(2.6rem,9vw,6.5rem)] font-semibold leading-none tracking-[0.06em]">{code}</p>
              <p className="mono-s mt-6! muted">Or open this address</p>
              <p className="mono mt-1! break-all text-[length:var(--t-m)] leading-snug">{url}</p>
              <div className="mt-6! flex flex-wrap items-center gap-3">
                <button type="button" className="btn" onClick={copy}>Copy link</button>
                <p className="mono-s" role="status">
                  {copied === "ok" ? "Copied to the clipboard" : copied === "fail" ? "Copy failed. Select the address and copy it by hand." : ""}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
