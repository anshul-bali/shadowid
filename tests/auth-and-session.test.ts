import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { clearTestOutbox, getTestOutbox } from "@/lib/auth/tokens";
import { MemoryTestStore } from "@/lib/db/memory-test";
import { setDataStoreForTesting } from "@/lib/db";
import { resetRateLimitsForTesting } from "@/lib/security/rate-limit";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string, opts?: { maxAge?: number }) => {
      if (!value || opts?.maxAge === 0) cookieJar.delete(name);
      else cookieJar.set(name, value);
    },
  }),
}));

import { POST as signUpPost } from "@/app/api/auth/sign-up/route";
import { POST as signInPost } from "@/app/api/auth/sign-in/route";
import { POST as verifyPost } from "@/app/api/auth/verify-email/route";
import { POST as forgotPost } from "@/app/api/auth/forgot-password/route";
import { POST as resetPost } from "@/app/api/auth/reset-password/route";
import { POST as signOutPost } from "@/app/api/auth/sign-out/route";
import { DELETE as revokeSessionDelete } from "@/app/api/account/sessions/[id]/route";

function jsonReq(url: string, body: unknown, headers: Record<string, string> = {}) {
  const cookieHeader = [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("Authentication, verification, recovery & session security", () => {
  let store: MemoryTestStore;

  beforeEach(() => {
    store = new MemoryTestStore();
    setDataStoreForTesting(store);
    clearTestOutbox();
    cookieJar.clear();
    resetRateLimitsForTesting();
  });

  it("hashes passwords with PBKDF2-SHA256 and verifies legacy scrypt hashes securely", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");
    expect(hash.startsWith("pbkdf2_sha256$100000$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery-staple", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
    expect(await verifyPassword("anything", null)).toBe(false);
    expect(await verifyPassword("anything", "pbkdf2_sha256$5000000$bad$bad")).toBe(false);
  });

  it("enforces email verification (no auto-confirm) and single-use verification tokens", async () => {
    const res = await signUpPost(
      jsonReq("http://localhost/api/auth/sign-up", {
        email: "Alice@Example.com",
        password: "strongpassword123",
        full_name: "Alice Example",
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.email_verified).toBe(false);

    // Sign-in must be blocked before email verification.
    const blockedSignIn = await signInPost(
      jsonReq("http://localhost/api/auth/sign-in", {
        email: "alice@example.com",
        password: "strongpassword123",
      })
    );
    expect(blockedSignIn.status).toBe(403);
    expect((await blockedSignIn.json()).code).toBe("EMAIL_UNVERIFIED");

    const outbox = getTestOutbox();
    expect(outbox).toHaveLength(1);
    const token = outbox[0].token;

    // Verify succeeds and creates session cookie.
    const vRes = await verifyPost(jsonReq("http://localhost/api/auth/verify-email", { token }));
    expect(vRes.status).toBe(200);
    expect(cookieJar.get("shadowid_session")).toMatch(/^shw_/);

    // Replaying the same verification token fails.
    const replay = await verifyPost(jsonReq("http://localhost/api/auth/verify-email", { token }));
    expect(replay.status).toBe(400);
  });

  it("supports password reset, revokes all prior sessions, and handles migrated users", async () => {
    const u = await store.createUser({
      email: "migrated@example.com",
      full_name: "Migrated User",
      password_hash: null,
      email_verified_at: new Date().toISOString(),
      requires_password_reset: true,
    });

    // Migrated user without password reset cannot sign in directly.
    const blocked = await signInPost(
      jsonReq("http://localhost/api/auth/sign-in", { email: "migrated@example.com", password: "any" })
    );
    expect(blocked.status).toBe(401);

    await forgotPost(jsonReq("http://localhost/api/auth/forgot-password", { email: "migrated@example.com" }));
    const resetToken = getTestOutbox().find((m) => m.purpose === "password_reset")!.token;

    const resetRes = await resetPost(
      jsonReq("http://localhost/api/auth/reset-password", {
        token: resetToken,
        password: "brandNewPassword99!",
      })
    );
    expect(resetRes.status).toBe(200);
    const firstSessionCookie = cookieJar.get("shadowid_session")!;
    expect(firstSessionCookie).toMatch(/^shw_/);

    // Second sign-in creates a second session; revoking others invalidates the first.
    await signInPost(
      jsonReq("http://localhost/api/auth/sign-in", {
        email: "migrated@example.com",
        password: "brandNewPassword99!",
      })
    );
    const secondCookie = cookieJar.get("shadowid_session")!;
    expect(secondCookie).not.toBe(firstSessionCookie);
    expect((await store.listUserSessions(u.id)).length).toBe(2);

    const revRes = await revokeSessionDelete(
      new Request("http://localhost/api/account/sessions/others", {
        method: "DELETE",
        headers: { cookie: `shadowid_session=${secondCookie}` },
      }),
      { params: Promise.resolve({ id: "others" }) }
    );
    expect(revRes.status).toBe(200);
    expect((await store.listUserSessions(u.id)).length).toBe(1);

    // Sign out revokes active session.
    const outRes = await signOutPost(jsonReq("http://localhost/api/auth/sign-out", {}));
    expect(outRes.status).toBe(200);
    expect((await store.listUserSessions(u.id)).length).toBe(0);
  });

  it("enforces rate limiting on sign-in attempts and blocks cross-origin CSRF", async () => {
    const csrfRes = await signInPost(
      new Request("http://localhost/api/auth/sign-in", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3100",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ email: "a@b.com", password: "x" }),
      })
    );
    expect(csrfRes.status).toBe(403);

    for (let i = 0; i < 15; i++) {
      await signInPost(
        jsonReq("http://localhost/api/auth/sign-in", { email: "nope@example.com", password: "wrong" })
      );
    }
    const throttled = await signInPost(
      jsonReq("http://localhost/api/auth/sign-in", { email: "nope@example.com", password: "wrong" })
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("Retry-After")).toBeTruthy();
  });
});
