"use client";

import { useState, type FormEvent, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button, Card, Spinner } from "@/components/ui";

const ALLOWED_NEXT_RE = /^\/(dashboard|scan|reports|history|remediation|documents|settings|status)(?:\/|\?|$)/;

function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedNext = searchParams.get("next") || "/dashboard";
  const next =
    ALLOWED_NEXT_RE.test(requestedNext) && !/[\\\u0000-\u001f]/.test(requestedNext)
      ? requestedNext
      : "/dashboard";
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [emailVal, setEmailVal] = useState("");
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setCode(null);
    setResendMsg(null);

    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    setEmailVal(email);

    const res = await fetch("/api/auth/sign-in", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "Sign-in failed");
      setCode(data.code ?? null);
      setLoading(false);
      return;
    }
    router.replace(next);
    router.refresh();
  }

  async function resendVerification() {
    if (!emailVal) return;
    const res = await fetch("/api/auth/resend-verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: emailVal }),
    });
    const d = await res.json().catch(() => ({}));
    setResendMsg(d.message ?? "Verification link sent if eligible.");
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 px-4 py-16">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Sign in to ShadowID</h1>
        <p className="mt-1 text-sm text-muted">Your scans, evidence, and reports are private to your account.</p>
      </div>
      <Card>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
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
            <span className="flex items-center justify-between">
              <span>Password</span>
              <Link href="/forgot-password" className="text-xs text-accent underline">
                Forgot password?
              </Link>
            </span>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus:border-accent"
              placeholder="••••••••"
            />
          </label>

          {error ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
              <p>{error}</p>
              {code === "EMAIL_UNVERIFIED" ? (
                <button
                  type="button"
                  onClick={() => void resendVerification()}
                  className="mt-2 text-xs text-accent underline"
                >
                  Resend verification email
                </button>
              ) : null}
              {code === "PASSWORD_RESET_REQUIRED" ? (
                <Link href="/forgot-password" className="mt-2 inline-block text-xs text-accent underline">
                  Reset password to complete account migration
                </Link>
              ) : null}
            </div>
          ) : null}

          {resendMsg ? (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {resendMsg}
            </p>
          ) : null}

          <Button type="submit" disabled={loading}>
            {loading ? <Spinner /> : null} Sign in
          </Button>
        </form>
      </Card>
      <p className="text-center text-sm text-muted">
        No account yet?{" "}
        <Link href="/sign-up" className="text-accent underline">
          Create one
        </Link>{" "}
        — email verification is required.
      </p>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
