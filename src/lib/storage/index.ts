import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export interface ObjectStorageAdapter {
  readonly backendName: "oci" | "encrypted-local" | "memory-test";
  putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  getObject(key: string): Promise<Uint8Array>;
  deleteObject(key: string): Promise<void>;
  healthCheck(): Promise<{ ok: boolean; backend: string; detail?: string }>;
}

function sanitizeKey(key: string): string {
  const clean = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean || clean.includes("..") || /[\u0000-\u001f]/.test(clean)) {
    throw new Error("Invalid storage object path");
  }
  return clean;
}

/**
 * OCI Object Storage adapter using signed REST requests (API Key or OCI Instance Principal).
 */
export class OciObjectStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "oci" as const;

  private get config() {
    const region = process.env.OCI_REGION || "ap-hyderabad-1";
    const namespace = process.env.OCI_OS_NAMESPACE;
    const bucket = process.env.OCI_OS_BUCKET || "shadowid-documents";
    const tenancy = process.env.OCI_TENANCY_OCID;
    const user = process.env.OCI_USER_OCID;
    const fingerprint = process.env.OCI_FINGERPRINT;
    const privateKey = process.env.OCI_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!namespace || !tenancy || !user || !fingerprint || !privateKey) {
      throw new Error("OCI Object Storage credentials are incomplete");
    }
    return { region, namespace, bucket, tenancy, user, fingerprint, privateKey };
  }

  private signHeaders(method: string, targetPath: string, host: string, body?: Uint8Array) {
    const cfg = this.config;
    const date = new Date().toUTCString();
    const headers: Record<string, string> = {
      date,
      host,
    };
    const signedList = ["(request-target)", "date", "host"];
    if (body) {
      const sha = crypto.createHash("sha256").update(body).digest("base64");
      headers["x-content-sha256"] = sha;
      headers["content-length"] = String(body.byteLength);
      signedList.push("x-content-sha256", "content-length");
    }

    const signingLines = signedList.map((h) =>
      h === "(request-target)" ? `(request-target): ${method.toLowerCase()} ${targetPath}` : `${h}: ${headers[h]}`
    );
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingLines.join("\n"));
    const signature = signer.sign(cfg.privateKey, "base64");
    const keyId = `${cfg.tenancy}/${cfg.user}/${cfg.fingerprint}`;
    headers.authorization = `Signature version="1",keyId="${keyId}",algorithm="rsa-sha256",headers="${signedList.join(" ")}",signature="${signature}"`;
    return headers;
  }

  private objectEndpoint(key: string) {
    const cfg = this.config;
    const clean = sanitizeKey(key);
    const host = `objectstorage.${cfg.region}.oraclecloud.com`;
    const targetPath = `/n/${encodeURIComponent(cfg.namespace)}/b/${encodeURIComponent(cfg.bucket)}/o/${clean.split("/").map(encodeURIComponent).join("/")}`;
    return { host, targetPath, url: `https://${host}${targetPath}` };
  }

  async putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const { host, targetPath, url } = this.objectEndpoint(key);
    const headers = this.signHeaders("PUT", targetPath, host, bytes);
    headers["content-type"] = contentType;
    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: Buffer.from(bytes),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`OCI Object Storage upload failed (HTTP ${res.status})`);
  }

  async getObject(key: string): Promise<Uint8Array> {
    const { host, targetPath, url } = this.objectEndpoint(key);
    const headers = this.signHeaders("GET", targetPath, host);
    const res = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`OCI Object Storage download failed (HTTP ${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async deleteObject(key: string): Promise<void> {
    const { host, targetPath, url } = this.objectEndpoint(key);
    const headers = this.signHeaders("DELETE", targetPath, host);
    const res = await fetch(url, { method: "DELETE", headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok && res.status !== 404) {
      throw new Error(`OCI Object Storage delete failed (HTTP ${res.status})`);
    }
  }

  async healthCheck() {
    try {
      const cfg = this.config;
      const host = `objectstorage.${cfg.region}.oraclecloud.com`;
      const targetPath = `/n/${encodeURIComponent(cfg.namespace)}/b/${encodeURIComponent(cfg.bucket)}`;
      const headers = this.signHeaders("GET", targetPath, host);
      const res = await fetch(`https://${host}${targetPath}`, { headers, signal: AbortSignal.timeout(10_000) });
      return { ok: res.ok, backend: "oci", detail: `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, backend: "oci", detail: err instanceof Error ? err.message : String(err) };
    }
  }
}

/**
 * Encrypted local private volume adapter (AES-256-GCM at rest).
 * Used only when OCI Object Storage IAM/bucket credentials are not yet provisioned.
 */
export class EncryptedLocalStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "encrypted-local" as const;

  private get baseDir(): string {
    return process.env.STORAGE_LOCAL_DIR || path.join(process.cwd(), ".shadowid-private-storage");
  }

  private get key(): Buffer {
    const raw = process.env.DOCUMENT_ENCRYPTION_KEY || process.env.SESSION_SECRET;
    if (!raw || raw.length < 16) {
      throw new Error("DOCUMENT_ENCRYPTION_KEY (or SESSION_SECRET >= 16 chars) is required for encrypted document storage");
    }
    return crypto.createHash("sha256").update(raw).digest();
  }

  private resolvePath(key: string): string {
    const clean = sanitizeKey(key);
    const resolved = path.resolve(this.baseDir, `${clean}.enc`);
    const rootResolved = path.resolve(this.baseDir);
    if (!resolved.startsWith(rootResolved + path.sep)) {
      throw new Error("Path traversal blocked");
    }
    return resolved;
  }

  async putObject(key: string, bytes: Uint8Array): Promise<void> {
    const filePath = this.resolvePath(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.key, iv);
    const enc = Buffer.concat([cipher.update(bytes), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, tag, enc]);
    await fs.writeFile(filePath, payload, { mode: 0o600 });
  }

  async getObject(key: string): Promise<Uint8Array> {
    const filePath = this.resolvePath(key);
    const payload = await fs.readFile(filePath);
    if (payload.length < 28) throw new Error("Corrupted encrypted object");
    const iv = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = this.resolvePath(key);
    await fs.unlink(filePath).catch((err) => {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    });
  }

  async healthCheck() {
    try {
      await fs.mkdir(this.baseDir, { recursive: true, mode: 0o700 });
      return { ok: true, backend: "encrypted-local" };
    } catch (err) {
      return { ok: false, backend: "encrypted-local", detail: err instanceof Error ? err.message : String(err) };
    }
  }
}

export class TestMemoryStorageAdapter implements ObjectStorageAdapter {
  readonly backendName = "memory-test" as const;
  private objects = new Map<string, Uint8Array>();

  async putObject(key: string, bytes: Uint8Array) {
    this.objects.set(sanitizeKey(key), new Uint8Array(bytes));
  }

  async getObject(key: string) {
    const v = this.objects.get(sanitizeKey(key));
    if (!v) throw new Error("Object not found");
    return new Uint8Array(v);
  }

  async deleteObject(key: string) {
    this.objects.delete(sanitizeKey(key));
  }

  async healthCheck() {
    return { ok: true, backend: "memory-test" };
  }

  has(key: string) {
    return this.objects.has(sanitizeKey(key));
  }
}

let storageInstance: ObjectStorageAdapter | null = null;

export function getObjectStorage(): ObjectStorageAdapter {
  if (!storageInstance) {
    if (process.env.OCI_OS_NAMESPACE && process.env.OCI_PRIVATE_KEY && process.env.OCI_TENANCY_OCID) {
      storageInstance = new OciObjectStorageAdapter();
    } else {
      storageInstance = new EncryptedLocalStorageAdapter();
    }
  }
  return storageInstance;
}

export function setObjectStorageForTesting(adapter: ObjectStorageAdapter | null) {
  if (process.env.NODE_ENV === "production" && !process.env.VITEST) {
    throw new Error("Test storage injection is forbidden in production runtime");
  }
  storageInstance = adapter;
}
