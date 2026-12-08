"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/dashboard", label: "Studies" },
  { href: "/study/new", label: "New study" },
];

export function StaffNav() {
  const path = usePathname();
  return (
    <nav aria-label="Staff" className="flex items-center gap-6 text-sm">
      {links.map((l) => {
        const current = path === l.href || (l.href === "/dashboard" && path.startsWith("/dashboard"));
        return (
          <Link
            key={l.href}
            href={l.href}
            className="group inline-flex min-h-11 items-center"
            aria-current={current ? "page" : undefined}
          >
            {/* The underline lives on the label so the tap area can be tall while the line hugs the text. */}
            <span className={`draw group-focus-visible:[background-size:100%_1px] ${current ? "[background-size:100%_1px]" : ""}`}>
              {l.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
