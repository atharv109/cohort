import Link from "next/link";
import { errorText } from "./format";

export function AuthPanel() {
  return (
    <section className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-12" aria-labelledby="auth-h">
      <div className="slip p-6 sm:p-10" data-state="broken">
        <p className="mono-s text-breach">403 no role</p>
        <h1 id="auth-h" className="mt-3! text-[length:var(--t-l)]! font-semibold! leading-tight tracking-tight">
          You are signed in but your account has no researcher or staff role
        </h1>
        <p className="mt-4! max-w-[62ch]">
          The dashboard only opens for accounts that carry the researcher or staff role. Ask the person who runs your
          Auth0 tenant to assign one of those roles to this account, then sign out and sign back in so the new role is
          included in your token.
        </p>
        <div className="mt-6! flex flex-wrap gap-3">
          <a className="btn" href="/auth/logout" data-no-transition>Sign out</a>
          <Link className="btn btn--ghost" href="/">Back to the site</Link>
        </div>
      </div>
    </section>
  );
}

export function NotFoundPanel() {
  return (
    <section className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-12" aria-labelledby="nf-h">
      <div className="sheet p-6 sm:p-10">
        <svg className="mb-6! text-ink" width="220" height="40" viewBox="0 0 220 40" fill="none" aria-hidden="true">
          <path d="M0 20h120" stroke="currentColor" strokeWidth="1.8" />
          <path d="M132 14l12 12M144 14l-12 12" stroke="var(--c-breach)" strokeWidth="2" />
          <path d="M160 20h60" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2 6" />
        </svg>
        <h1 id="nf-h" className="text-[length:var(--t-l)]! font-semibold! leading-tight tracking-tight">No study on this paper</h1>
        <p className="mt-3! max-w-[56ch] muted">
          Either the link is mistyped or the study was removed. Pick one from your list.
        </p>
        <div className="mt-6! flex flex-wrap gap-3">
          <Link className="btn" href="/dashboard">All studies</Link>
          <Link className="btn btn--ghost" href="/study/new">New study</Link>
        </div>
      </div>
    </section>
  );
}

/** First load failed and there is nothing to show yet. */
export function OfflinePanel({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <section className="mx-auto! max-w-[1680px] px-[var(--gutter)] py-12" aria-labelledby="off-h">
      <div className="sheet p-6 sm:p-10">
        <p className="mono-s muted">{errorText(error)}</p>
        <h1 id="off-h" className="mt-3! text-[length:var(--t-l)]! font-semibold! leading-tight tracking-tight">The server did not answer</h1>
        <p className="mt-3! max-w-[56ch] muted">Check your connection and that the Cohort API is running. This page retries on its own.</p>
        <button type="button" className="btn mt-6!" onClick={onRetry}>Retry now</button>
      </div>
    </section>
  );
}

/** Data is on screen but the latest refresh failed. */
export function RetryBanner({ error, since, onRetry }: { error: unknown; since: string | null; onRetry: () => void }) {
  return (
    <div role="alert" className="mb-4! flex flex-wrap items-center justify-between gap-3 border border-ink bg-paper px-4 py-3">
      <p className="text-sm">
        <strong className="font-semibold">Connection lost.</strong>{" "}
        {since ? `Showing the data from ${since}. ` : ""}Retrying every few seconds.
        <span className="mono-s muted ml-2!">{errorText(error)}</span>
      </p>
      <button type="button" className="btn btn--ghost" onClick={onRetry}>Retry now</button>
    </div>
  );
}
