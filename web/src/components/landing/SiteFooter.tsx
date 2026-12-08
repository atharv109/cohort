import Link from "next/link";
import { footer, nav, site } from "@/data/site";
import { signInAttrs, signInHref } from "@/lib/authLinks";

export function SiteFooter() {
  return (
    <footer className="ld-footer paper">
      <div className="ld-wrap">
        <div className="ld-footer__cols">
          <nav aria-label="On this page">
            <p className="mono-s muted">{site.name}</p>
            <ul>
              {footer.nav.map((l) => (
                <li key={l.href}><a href={l.href} className="draw ld-nav__link">{l.label}</a></li>
              ))}
              <li><a href={signInHref} {...signInAttrs} className="draw ld-nav__link">{nav.signIn}</a></li>
              <li><Link href="/dashboard" className="draw ld-nav__link">{nav.cta}</Link></li>
            </ul>
          </nav>
          <div>
            <p className="mono-s muted">{footer.ethicsTitle}</p>
            <p className="ld-footer__text">{footer.ethics}</p>
          </div>
          <div>
            <p className="mono-s muted">{footer.colophonTitle}</p>
            <p className="ld-footer__text">{footer.colophon}</p>
          </div>
        </div>
        <div className="ld-footer__mark" aria-hidden="true">
          <span className="ld-footer__word display">{site.name}</span>
          <svg className="ld-footer__trace" viewBox="0 0 1200 40" preserveAspectRatio="none" focusable="false">
            <path d="M0 20H1010l8-16 12 32 9-16H1200" />
          </svg>
        </div>
      </div>
    </footer>
  );
}
