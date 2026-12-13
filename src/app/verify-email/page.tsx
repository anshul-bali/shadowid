"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Card, Spinner } from "@/components/ui";

function VerifyEmailInner() {
  const router = useRouter();
  const params = useSearchParams();
  const initialToken = params.get("token") ?? "";
  const [token, setToken] = useState(initialToken);
  const [status, setStatus] = useState<"idle" | "verifying" | "done" | "error">(
    initialToken ? "verifying" : "idle"
  );
  const [error, setError] = useState<string | null>(null);

  async function verifyNow(val: string) {
    setStatus("verifying");
    setError(null);
    const res = await fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: val.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setStatus("error");
      setError(data.error ?? "Verification failed");
      return;
    }
    setStatus("done");
    router.replace("/dashboard");
    router.refresh();
  }

  useEffect(() => {
    if (!initialToken) return;
    let active = true;
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: initialToken.trim() }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setStatus("error");
          setError(data.error ?? "Verification failed");
          return;
        }
        setStatus("done");
        router.replace("/dashboard");
        router.refresh();
      })
      .catch(() => {
        if (active) {
          setStatus("error");
          setError("Verification request failed");
        }
      });
    return () => {
      active = false;
    };
  }, [initialToken, router]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (token.trim()) void verifyNow(token);
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <Card>
        <h1 className="text-xl font-bold">Verify email</h1>
        <p className="mt-1 text-sm text-muted">
          Confirm your email verification token to activate your session.
        </p>
        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
          <input
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste verification token (vrf_...)"
            required
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
          />
          {error ? (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </p>
          ) : null}
          {status === "done" ? (
            <p className="text-sm text-emerald-400">Email verified! Redirecting…</p>
          ) : null}
          <Button type="submit" disabled={status === "verifying"}>
            {status === "verifying" ? <Spinner /> : null} Verify email
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmailInner />
    </Suspense>
  );
}
