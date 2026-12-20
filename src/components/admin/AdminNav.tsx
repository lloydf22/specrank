"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";

export function AdminNav({ links }: { links: Array<{ href: string; label: string }> }) {
  const pathname = usePathname();
  // Positions and reports belong to the Dashboard section.
  const section = (href: string) => (href === "/dashboard" ? ["/dashboard", "/positions", "/reports"] : [href]).some((p) => pathname === p || pathname.startsWith(p + "/"));
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-2.5 sm:px-6">
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight">
          <img src="/icon.svg" alt="" className="h-6 w-6" />
          SpecRank
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={section(l.href) ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${section(l.href) ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <OrganizationSwitcher hidePersonal={false} afterSelectOrganizationUrl="/dashboard" />
          <UserButton />
        </div>
      </div>
      <nav aria-label="Main (mobile)" className="flex gap-1 overflow-x-auto border-t border-border px-3 py-1.5 md:hidden">
        {links.map((l) => (
          <Link key={l.href} href={l.href} aria-current={section(l.href) ? "page" : undefined}
            className={`shrink-0 rounded-md px-3 py-1.5 text-sm ${section(l.href) ? "bg-muted font-medium text-foreground" : "text-muted-foreground"}`}>
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
