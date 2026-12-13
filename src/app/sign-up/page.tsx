"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button, Card, Spinner } from "@/components/ui";

export default function SignUpPage() {
  const [error, setError] = useState<string | null>(null);
  const [createdEmail, setCreatedEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const fullName = String(form.get("full_name") ?? "").trim();

    const res = await fetch("/api/auth/sign-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, full_name: fullName }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Sign-up failed");
      return;
    }
    setCreatedEmail(data.email ?? email);
  }

  if (createdEmail) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <Card className="border-emerald-500/30 bg-emerald-500/5">
          <h1 className="text-xl font-bold">Verify your email address</h1>
          <p className="mt-2 text-sm text-muted">
            We created your ShadowID account for <span className="text-foreground font-medium">{createdEmail}</span>.
            Check your inbox for the verification link before signing in.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button href="/verify-email">Enter verification token</Button>
            <Button href="/sign-in" variant="secondary">Back to sign in</Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 px-4 py-16">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Create your ShadowID account</h1>
        <p className="mt-1 text-sm text-muted">
          Accounts are private and require verified email before running scans or uploading documents.
        </p>
      </div>
      <Card>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm">
            Full name <span className="text-muted">(optional)</span>
            <input
              name="full_name"
              type="text"
              maxLength={120}
              autoComplete="name"
              className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus:border-accent"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus:border-accent"
              placeholder="you@example.com"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Password <span className="text-muted">(8–128 characters)</span>
            <input
              name="password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus:border-accent"
              placeholder="••••••••"
            />
          </label>
          {error ? (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={loading}>
            {loading ? <Spinner /> : null} Create account
          </Button>
        </form>
      </Card>
      <p className="text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="text-accent underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
