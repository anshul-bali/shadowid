import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: { default: "ShadowID — Know your public footprint", template: "%s · ShadowID" },
  description:
    "Consent-based identity exposure review. Search public sources for your own identity, review possible impersonation, track remediation, and compute an auditable Shadow Score.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased dark`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-1.5 focus:text-sm focus:text-white"
        >
          Skip to main content
        </a>
        <SiteHeader />
        <main id="main-content" className="flex-1">
          {children}
        </main>
        <footer className="border-t border-border py-6 text-center text-xs text-muted px-4">
          ShadowID 2.0 — experimental privacy &amp; exposure review platform. Findings are evidence for human review,
          never confirmed accusations. Scans run only on identities you own or are authorized to submit.
        </footer>
      </body>
    </html>
  );
}
