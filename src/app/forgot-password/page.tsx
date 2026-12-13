"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button, Card, Spinner } from "@/components/ui";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    const res = await fetch("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const d = await res.json().catch(() => ({}));
    setLoading(false);
    setMessage(d.message ?? "If an account exists, a reset link has been sent.");
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <Card>
        <h1 className="text-xl font-bold">Reset your password</h1>
        <p className="mt-1 text-sm text-muted">
          Enter your account email to receive a password reset link. Resetting revokes all active sessions.
        </p>
        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
          />
          {message ? (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {message}
            </p>
          ) : null}
          <Button type="submit" disabled={loading}>
            {loading ? <Spinner /> : null} Send reset link
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-muted">
          Already have a token? <Link href="/reset-password" className="text-accent underline">Set new password</Link>
        </p>
      </Card>
    </div>
  );
}
