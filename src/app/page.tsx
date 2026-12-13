import { Badge, Button, Card } from "@/components/ui";

const steps = [
  {
    title: "1. Verified consent & authority",
    body: "Submit only your own identity (or one you are explicitly authorized to represent) after email verification and recorded consent.",
  },
  {
    title: "2. Persistent background collection",
    body: "An isolated server-side worker queries Tavily and public sources (GitHub, Wikipedia, HN, OpenAlex) with strict SSRF controls and logs every query outcome.",
  },
  {
    title: "3. Evidence-first AI review",
    body: "Research, Match, and Report agents extract signals, require verbatim matching quotes before confirming a page, and treat all web text as untrusted data.",
  },
  {
    title: "4. Remediation & exposure history",
    body: "Compare scans over time, run local-first document privacy checks before uploading, use copyable removal templates, and export or delete your data anytime.",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4">
      <section className="py-16 sm:py-20 text-center">
        <Badge tone="violet" className="mb-4">
          ShadowID 2.0 · consent-based privacy &amp; exposure review
        </Badge>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          Know your <span className="text-accent">public footprint</span> and act on it safely
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-muted">
          ShadowID searches public web sources for your own identity with explicit consent, links every
          finding to saved evidence, tracks changes across scans, and keeps uncertain matches flagged for
          human review.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button href="/sign-up">Create an account</Button>
          <Button href="/demo" variant="secondary">
            View synthetic demo
          </Button>
        </div>
      </section>

      <section className="grid gap-4 pb-14 sm:grid-cols-2">
        {steps.map((s) => (
          <Card key={s.title}>
            <h2 className="font-semibold">{s.title}</h2>
            <p className="mt-2 text-sm text-muted">{s.body}</p>
          </Card>
        ))}
      </section>

      <section className="pb-20">
        <Card className="border-accent/30 bg-accent/5">
          <h2 className="text-lg font-semibold">How ShadowID protects your privacy</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted">
            <li>
              <span className="font-medium text-foreground">No auto-confirmed public accounts:</span> email
              verification is required before creating live scans or uploading documents.
            </li>
            <li>
              <span className="font-medium text-foreground">Background persistence:</span> closing your
              browser never interrupts an authorized scan; cancel or retry safely at any stage.
            </li>
            <li>
              <span className="font-medium text-foreground">Local-first document pre-check:</span> inspect
              images and PDFs for PII patterns and metadata in your browser before deciding whether to upload.
            </li>
            <li>
              <span className="font-medium text-foreground">Full user control:</span> withdraw consent, revoke
              active sessions, export your records in JSON, or permanently delete your account.
            </li>
          </ul>
          <p className="mt-4 text-xs text-muted">
            Want to preview the report format without an account? Visit{" "}
            <a href="/demo" className="text-accent underline">/demo</a> for a strictly synthetic example.
          </p>
        </Card>
      </section>
    </div>
  );
}
