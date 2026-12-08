import { loginOff } from "@/lib/authLinks";
import { StaffNav } from "./StaffNav";
import { Wordmark } from "./Wordmark";

export function StaffShell({ email, children }: { email: string; children: React.ReactNode }) {
  return (
    <div className="paper min-h-dvh">
      <header className="sticky top-0 z-50 border-b border-line bg-paper">
        <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-4 px-[var(--gutter)] py-3">
          <div className="flex items-center gap-8">
            <Wordmark className="text-lg" />
            <StaffNav />
          </div>
          <div className="flex items-center gap-4">
            <span className="mono-s muted hidden max-w-[22ch] truncate sm:inline" title={email}>{email}</span>
            {!loginOff && <a href="/auth/logout" data-no-transition className="draw text-sm">Log out</a>}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
    </div>
  );
}
