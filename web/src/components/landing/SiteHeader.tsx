import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { signInAttrs, signInHref } from "@/lib/authLinks";
import { nav } from "@/data/site";

export function SiteHeader() {
  return (
    <header className="ld-header">
      <div className="ld-wrap ld-header__in">
        <Wordmark className="text-lg ld-brand" />
        <nav className="ld-nav" aria-label="Primary">
          <a href={signInHref} {...signInAttrs} className="draw ld-nav__link">{nav.signIn}</a>
          <Link href="/dashboard" className="btn ld-nav__cta">{nav.cta}</Link>
        </nav>
      </div>
    </header>
  );
}
