const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function fromBase64(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Sha256(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as unknown as BufferSource,
      iterations,
    },
    keyMaterial,
    HASH_BYTES * 8
  );
  return new Uint8Array(bits);
}

/**
 * Hashes passwords with Web Crypto PBKDF2-SHA256 (100,000 iterations),
 * executed natively in BoringSSL on Cloudflare Workers without blowing the 10ms JS CPU limit.
 */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8 || password.length > 128) {
    throw new Error("Password must be between 8 and 128 characters.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derivePbkdf2Sha256(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash || !password || password.length > 128) return false;
  const parts = storedHash.split("$");

  if (parts[0] === "pbkdf2_sha256" && parts.length === 4) {
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 100_000) {
      return false;
    }
    try {
      const salt = fromBase64(parts[2]);
      const expected = fromBase64(parts[3]);
      if (salt.length === 0 || expected.length !== HASH_BYTES) return false;
      const actual = await derivePbkdf2Sha256(password, salt, iterations);
      return timingSafeEqualBytes(actual, expected);
    } catch {
      return false;
    }
  }

  // Compatibility verification path for legacy scrypt hashes if present.
  if (parts[0] === "scrypt" && parts.length === 3) {
    const [, saltB64, hashB64] = parts;
    if (!saltB64 || !hashB64) return false;
    try {
      const nodeCrypto = await import("node:crypto");
      const salt = Buffer.from(saltB64, "base64");
      const expected = Buffer.from(hashB64, "base64");
      if (expected.length !== 64) return false;
      const actual = await new Promise<Buffer>((resolve, reject) => {
        nodeCrypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
          if (err) reject(err);
          else resolve(key as Buffer);
        });
      });
      return nodeCrypto.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }

  return false;
}
