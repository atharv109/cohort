"use client";

import { useRef, useState } from "react";

/** Quiet ghost button plus a native confirmation dialog. */
export function WithdrawDialog({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      ref.current?.close();
    } catch {
      setError("We could not reach the study. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn--ghost min-h-12 w-full" onClick={() => ref.current?.showModal()}>
        Withdraw
      </button>
      <dialog
        ref={ref}
        aria-labelledby="wd-h"
        className="sheet m-auto! w-[min(92vw,26rem)] p-6 text-ink backdrop:bg-ink/50"
        onClose={() => { setBusy(false); setError(null); }}
      >
        <h2 id="wd-h" className="text-2xl! font-semibold! tracking-tight">Withdraw from the study?</h2>
        <p className="mt-3!">
          We stop collecting data from this phone. You can not rejoin with this device unless you scan again.
        </p>
        {error && <p role="alert" className="mt-3! text-breach">{error}</p>}
        <div className="mt-6! grid gap-2">
          <button type="button" className="btn min-h-14 text-lg" disabled={busy} onClick={() => void confirm()}>
            {busy ? "Withdrawing" : "Yes, withdraw"}
          </button>
          <button type="button" className="btn btn--ghost min-h-14 text-lg" autoFocus onClick={() => ref.current?.close()}>
            Keep me in the study
          </button>
        </div>
      </dialog>
    </>
  );
}
