import { Wordmark } from "./Wordmark";

/** One-handed phone layout: a slim header, a centered column, safe-area padding. */
export function ParticipantShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="paper min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <header className="border-b border-line bg-paper pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-lg items-center justify-between px-5 py-3">
          <Wordmark className="text-base" />
          <span className="mono-s muted">Study participant</span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-lg px-5 py-6">{children}</main>
    </div>
  );
}
