"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";

const AUTH_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/reports", label: "Reports" },
  { href: "/history", label: "History" },
  { href: "/remediation", label: "Remediation" },
  { href: "/documents", label: "Documents" },
  { href: "/status", label: "Status" },
  { href: "/settings", label: "Settings" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (active) setAuthenticated(Boolean(d?.authenticated));
      })
      .catch(() => {
        if (active) setAuthenticated(false);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const navCls = (href: string) =>
    "rounded-md px-2.5 py-1.5 text-sm transition-colors " +
    (pathname === href || pathname.startsWith(`${href}/`)
      ? "bg-card text-foreground font-medium"
      : "text-muted hover:bg-card hover:text-foreground");

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" onClick={() => setMenuOpen(false)}>
          <span className="grid size-7 place-items-center rounded-lg bg-accent/20 text-accent" aria-hidden="true">
            ◐
          </span>
          <span>ShadowID</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
          <Link href="/demo" className={navCls("/demo")}>
            Demo
          </Link>
          {authenticated ? (
            <>
              {AUTH_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={navCls(l.href)}>
                  {l.label}
                </Link>
              ))}
              <Link
                href="/scan/new"
                className="ml-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent/90"
              >
                New scan
              </Link>
            </>
          ) : (
            <Link
              href="/sign-in"
              className="ml-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent/90"
            >
              Sign in
            </Link>
          )}
        </nav>

        <button
          type="button"
          className="inline-flex items-center justify-center rounded-md border border-border p-2 text-muted hover:text-foreground md:hidden"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </div>

      {menuOpen ? (
        <nav
          className="border-t border-border bg-background px-4 py-3 flex flex-col gap-1 md:hidden"
          aria-label="Mobile navigation"
        >
          <Link href="/demo" className={navCls("/demo")} onClick={() => setMenuOpen(false)}>
            Demo
          </Link>
          {authenticated ? (
            <>
              {AUTH_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={navCls(l.href)} onClick={() => setMenuOpen(false)}>
                  {l.label}
                </Link>
              ))}
              <Link
                href="/scan/new"
                className="mt-1 rounded-md bg-accent px-3 py-2 text-center text-sm font-medium text-white hover:bg-accent/90"
                onClick={() => setMenuOpen(false)}
              >
                New scan
              </Link>
            </>
          ) : (
            <Link
              href="/sign-in"
              className="mt-1 rounded-md bg-accent px-3 py-2 text-center text-sm font-medium text-white hover:bg-accent/90"
              onClick={() => setMenuOpen(false)}
            >
              Sign in
            </Link>
          )}
        </nav>
      ) : null}
    </header>
  );
}
