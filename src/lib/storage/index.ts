import { getD1Database, getEnvVar, getR2Bucket } from "@/lib/cf-env";

export const MAX_D1_BLOB_BYTES = 1_310_720; // 1.25 MB plaintext keeps AES-GCM row safely under D1's 2 MB ceiling

export interface ObjectStorageAdapter {
  readonly backendName: "r2-encrypted" | "d1-encrypted-blobs" | "memory-encrypted";
  readonly maxObjectBytes: number;
  putObject(key: string, data: Uint8Array, contentType: string): Promise<void>;
  getObject(key: string): Promise<Uint8Array>;
  deleteObject(key: string): Promise<void>;
  healthCheck(): Promise<{ ok: boolean; backend: string; detail?: string }>;
}

export class PayloadTooLargeForBackendError extends Error {
  readonly status = 413;
  constructor(message: string) {
    super(message);
    this.name = "PayloadTooLargeForBackendError";
  }
}

let cachedFallbackKeyHex: string | null = null;

function getEncryptionSecretMaterial(): string {
  const configured = getEnvVar("DOCUMENT_ENCRYPTION_KEY") || getEnvVar("SESSION_SECRET");
  if (configured) return configured;

  if (getEnvVar("NODE_ENV") === "production" && !getEnvVar("VITEST")) {
    throw new Error("DOCUMENT_ENCRYPTION_KEY must be configured in production (wrangler secret put DOCUMENT_ENCRYPTION_KEY).");
  }

  if (!cachedFallbackKeyHex) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    cachedFallbackKeyHex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return cachedFallbackKeyHex;
}

async function importAesGcmKey(): Promise<CryptoKey> {
  const secret = getEncryptionSecretMaterial();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptBytesAesGcm(plaintext: Uint8Array): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const key = await importAesGcmKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    plaintext as unknown as BufferSource
  );
  return { iv, ciphertext: new Uint8Array(encrypted) };
}

export async function decryptBytesAesGcm(iv: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const key = await importAesGcmKey();
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );
  return new Uint8Array(decrypted);
}

const MAGIC = new TextEncoder().encode("SHWID2");

async function packEnvelope(plaintext: Uint8Array): Promise<Uint8Array> {
  const { iv, ciphertext } = await encryptBytesAesGcm(plaintext);
  const packed = new Uint8Array(MAGIC.length + iv.length + ciphertext.length);
  packed.set(MAGIC, 0);
  packed.set(iv, MAGIC.length);
  packed.set(ciphertext, MAGIC.length + iv.length);
  return packed;
}

async function unpackEnvelope(packed: Uint8Array): Promise<Uint8Array> {
  const header = new TextDecoder().decode(packed.subarray(0, MAGIC.length));
  if (header !== "SHWID2" || packed.length <= MAGIC.length + 12) {
    throw new Error("Unsupported or corrupted encrypted document envelope");
  }
  const iv = packed.subarray(MAGIC.length, MAGIC.length + 12);
  const ciphertext = packed.subarray(MAGIC.length + 12);
  return decryptBytesAesGcm(iv, ciphertext);
}

class R2EncryptedStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "r2-encrypted" as const;
  readonly maxObjectBytes = 10 * 1024 * 1024;

  constructor(private readonly bucket: R2Bucket) {}

  async putObject(key: string, data: Uint8Array, contentType: string): Promise<void> {
    const packed = await packEnvelope(data);
    await this.bucket.put(key, packed, {
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { originalContentType: contentType, envelope: "SHWID2" },
    });
  }

  async getObject(key: string): Promise<Uint8Array> {
    const obj = await this.bucket.get(key);
    if (!obj) throw new Error("Document object not found in R2");
    const bytes = new Uint8Array(await obj.arrayBuffer());
    return unpackEnvelope(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    await this.bucket.delete(key);
  }

  async healthCheck(): Promise<{ ok: boolean; backend: string; detail?: string }> {
    try {
      await this.bucket.head("__shadowid_healthcheck__");
      return { ok: true, backend: this.backendName };
    } catch (error) {
      return {
        ok: false,
        backend: this.backendName,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export class D1EncryptedStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "d1-encrypted-blobs" as const;
  readonly maxObjectBytes = MAX_D1_BLOB_BYTES;

  constructor(private readonly db: D1Database) {}

  async putObject(key: string, data: Uint8Array): Promise<void> {
    if (data.byteLength > MAX_D1_BLOB_BYTES) {
      throw new PayloadTooLargeForBackendError(
        "File exceeds the 1.25 MB D1 encrypted storage limit on Cloudflare Free without R2 enabled."
      );
    }
    const userId = key.split("/")[0] || "";
    if (!userId) {
      throw new Error("Invalid document storage key");
    }
    const { iv, ciphertext } = await encryptBytesAesGcm(data);
    const ivB64 = Buffer.from(iv).toString("base64");
    const now = new Date().toISOString();

    await this.db
      .prepare(
        `INSERT INTO document_blobs (storage_key, user_id, ciphertext, iv, byte_length, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(storage_key) DO UPDATE SET
           ciphertext = excluded.ciphertext,
           iv = excluded.iv,
           byte_length = excluded.byte_length`
      )
      .bind(key, userId, ciphertext, ivB64, data.byteLength, now)
      .run();
  }

  async getObject(key: string): Promise<Uint8Array> {
    const row = await this.db
      .prepare(`SELECT ciphertext, iv FROM document_blobs WHERE storage_key = ?`)
      .bind(key)
      .first<{ ciphertext: ArrayBuffer | number[] | Uint8Array; iv: string }>();

    if (!row) throw new Error("Document blob not found");
    const iv = new Uint8Array(Buffer.from(row.iv, "base64"));
    const ciphertext =
      row.ciphertext instanceof Uint8Array
        ? row.ciphertext
        : Array.isArray(row.ciphertext)
          ? new Uint8Array(row.ciphertext)
          : new Uint8Array(row.ciphertext);

    return decryptBytesAesGcm(iv, ciphertext);
  }

  async deleteObject(key: string): Promise<void> {
    await this.db.prepare(`DELETE FROM document_blobs WHERE storage_key = ?`).bind(key).run();
  }

  async healthCheck(): Promise<{ ok: boolean; backend: string; detail?: string }> {
    try {
      await this.db.prepare(`SELECT COUNT(*) AS cnt FROM document_blobs`).first();
      return {
        ok: true,
        backend: this.backendName,
        detail: "Encrypted D1 blob store active (max 1.25 MB/file without R2)",
      };
    } catch (error) {
      return {
        ok: false,
        backend: this.backendName,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export class TestMemoryStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "memory-encrypted" as const;
  readonly maxObjectBytes = 10 * 1024 * 1024;
  private readonly store = new Map<string, Uint8Array>();

  async putObject(key: string, data: Uint8Array): Promise<void> {
    this.store.set(key, await packEnvelope(data));
  }

  async getObject(key: string): Promise<Uint8Array> {
    const packed = this.store.get(key);
    if (!packed) throw new Error("Object not found");
    return unpackEnvelope(packed);
  }

  async deleteObject(key: string): Promise<void> {
    this.store.delete(key);
  }

  has(key: string): boolean {
    return this.store.has(key);
  }

  async healthCheck(): Promise<{ ok: boolean; backend: string }> {
    return { ok: true, backend: this.backendName };
  }
}

export class EncryptedLocalStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "memory-encrypted" as const;
  readonly maxObjectBytes = 10 * 1024 * 1024;

  private async resolveSafePath(key: string): Promise<{ fullPath: string; pathMod: typeof import("node:path"); fsMod: typeof import("node:fs/promises") }> {
    if (!key || key.includes("..") || key.startsWith("/") || key.includes("\\")) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const [fsMod, pathMod] = await Promise.all([import("node:fs/promises"), import("node:path")]);
    const root = getEnvVar("STORAGE_LOCAL_DIR") || pathMod.join(process.cwd(), ".shadowid-private-storage");
    const fullPath = pathMod.resolve(root, `${key}.enc`);
    const resolvedRoot = pathMod.resolve(root);
    if (!fullPath.startsWith(resolvedRoot + pathMod.sep)) {
      throw new Error(`Invalid storage path traversal attempt: ${key}`);
    }
    return { fullPath, pathMod, fsMod };
  }

  async putObject(key: string, data: Uint8Array): Promise<void> {
    const { fullPath, pathMod, fsMod } = await this.resolveSafePath(key);
    await fsMod.mkdir(pathMod.dirname(fullPath), { recursive: true });
    await fsMod.writeFile(fullPath, await packEnvelope(data));
  }

  async getObject(key: string): Promise<Uint8Array> {
    const { fullPath, fsMod } = await this.resolveSafePath(key);
    const bytes = await fsMod.readFile(fullPath);
    return unpackEnvelope(new Uint8Array(bytes));
  }

  async deleteObject(key: string): Promise<void> {
    const { fullPath, fsMod } = await this.resolveSafePath(key);
    await fsMod.unlink(fullPath).catch(() => undefined);
  }

  async healthCheck(): Promise<{ ok: boolean; backend: string }> {
    return { ok: true, backend: "local-encrypted" };
  }
}

let testAdapter: ObjectStorageAdapter | null = null;

export function setObjectStorageForTesting(adapter: ObjectStorageAdapter | null): void {
  testAdapter = adapter;
}

export function getObjectStorage(): ObjectStorageAdapter {
  if (testAdapter) return testAdapter;

  const r2 = getR2Bucket();
  if (r2) {
    return new R2EncryptedStorageAdapter(r2);
  }

  const d1 = getD1Database();
  if (d1) {
    return new D1EncryptedStorageAdapter(d1);
  }

  if (getEnvVar("VITEST")) {
    return new TestMemoryStorageAdapter();
  }

  throw new Error("No Cloudflare storage binding (DOCUMENTS_BUCKET or DB) is available.");
}
