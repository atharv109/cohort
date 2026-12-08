"use client";

import { useRef, useState } from "react";
import { ApiError, uploadProtocol, type Assumption } from "@/lib/api";
import { SAMPLE_PROTOCOL } from "@/data/sampleProtocol";
import { ReadingTrace } from "./ReadingTrace";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_CHARS = 200_000;

export interface ProtocolDraft { text: string; file: File | null }

function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 413) return "That file is too large. The limit is 5 MB. Paste the text instead, or use a smaller file.";
    if (err.status === 422) return `The protocol could not be read: ${err.detail}. Check the file or paste the text.`;
    return `The server said: ${err.detail}`;
  }
  return "Could not reach the server. Your protocol is still here. Try again.";
}

export function ProtocolStep({ studyId, draft, onDraft, onRead, hasReviewed }: {
  studyId: string; draft: ProtocolDraft; onDraft: (d: ProtocolDraft) => void;
  onRead: (a: Assumption[]) => void; hasReviewed: boolean;
}) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState("");
  const [failure, setFailure] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function take(file: File | undefined) {
    if (!file) return;
    setFileError("");
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    if (!["pdf", "txt", "md"].includes(ext)) { setFileError("Use a PDF, .txt or .md file."); return; }
    if (file.size > MAX_BYTES) { setFileError("That file is over 5 MB. Use a smaller file or paste the text."); return; }
    if (ext === "pdf") { onDraft({ text: "", file }); return; }
    try {
      onDraft({ file: null, text: await file.text() });
    } catch {
      setFileError("That file could not be read. Paste the text instead.");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFailure("");
    if (!draft.file && !draft.text.trim()) { setFileError("Add a protocol first: drop a file, paste text, or use the sample."); return; }
    if (draft.text.length > MAX_CHARS) { setFileError("That text is over 200,000 characters. Trim it and try again."); return; }
    setFileError("");
    setBusy(true);
    try {
      const rows = await uploadProtocol(studyId, draft.file ? { file: draft.file } : { text: draft.text });
      onRead(rows);
    } catch (err) {
      setFailure(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (busy) return <ReadingTrace />;

  const pdf = draft.file;
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <div
        className={`sheet relative p-5 text-center transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink sm:p-7 ${over ? "!border-ink bg-ground" : ""}`}
        style={{ borderStyle: "dashed" }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
      >
        <input
          ref={inputRef} id="p-file" aria-label="Protocol file" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          aria-describedby="p-file-hint p-file-err"
          onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }}
        />
        <p className="text-[0.9375rem] font-medium">{over ? "Release to load the file" : "Drop a protocol here, or choose a file"}</p>
        <p id="p-file-hint" className="mono-s muted mt-1.5!">PDF, .txt or .md, up to 5 MB</p>
        <span aria-hidden="true" className="btn btn--ghost pointer-events-none mt-4!">Choose a file</span>
      </div>
      <p id="p-file-err" className={fileError ? "text-[0.8125rem] font-medium text-breach" : "sr-only"} role={fileError ? "alert" : undefined}>{fileError}</p>

      {pdf && (
        <div className="sheet print-in flex items-center justify-between gap-3 p-3 pl-4">
          <p className="min-w-0 text-[0.9375rem]"><span className="mono-s muted block uppercase tracking-wider">PDF attached</span><span className="block truncate">{pdf.name}</span></p>
          <button type="button" className="btn btn--ghost shrink-0" onClick={() => onDraft({ ...draft, file: null })}>Remove</button>
        </div>
      )}

      <div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor="p-text" className="mono-s uppercase tracking-wider text-muted">Or paste the protocol text</label>
          <button type="button" className="btn btn--ghost" disabled={!!pdf} onClick={() => onDraft({ file: null, text: SAMPLE_PROTOCOL })}>Use the sample protocol</button>
        </div>
        <textarea
          id="p-text" className="field mono mt-2! block !text-[0.8125rem] leading-relaxed" rows={12}
          value={draft.text} disabled={!!pdf}
          onChange={(e) => onDraft({ ...draft, text: e.target.value })}
          placeholder={pdf ? "A PDF is attached. Remove it to paste text." : "Paste the methods or protocol section here."}
        />
        <p className="muted mt-1.5! text-[0.8125rem]">{pdf ? "The PDF is read as a file." : `${draft.text.length.toLocaleString("en-US")} characters`}</p>
      </div>

      {hasReviewed && (
        <p className="muted text-[0.8125rem]">Reading again replaces assumptions you have not decided on. Approved and rejected ones stay.</p>
      )}
      {failure && (
        <div role="alert" className="border-l-2 border-breach pl-3">
          <p className="text-[0.9375rem] font-medium text-breach">{failure}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="btn">{failure ? "Try again" : "Read the protocol"} <span className="arrow" aria-hidden="true">&rarr;</span></button>
        <span className="muted text-[0.8125rem]">Cohort reads it and proposes assumptions. You decide which become checks.</span>
      </div>
    </form>
  );
}
