import { AsyncLocalStorage } from "node:async_hooks";
import { env as cfWorkersEnv } from "cloudflare:workers";

export interface ScanStageMessage {
  type: "run_stage";
  scanId: string;
  userId: string;
  jobId: string;
  stage: "collecting" | "researching" | "matching" | "reporting";
}

export interface CloudflareRuntimeEnv {
  DB?: D1Database;
  SCAN_QUEUE?: Queue<ScanStageMessage>;
  DOCUMENTS_BUCKET?: R2Bucket;
  [key: string]: unknown;
}

const runtimeEnvStorage = new AsyncLocalStorage<CloudflareRuntimeEnv>();

export function runWithCloudflareEnv<T>(env: CloudflareRuntimeEnv, fn: () => Promise<T>): Promise<T> {
  return runtimeEnvStorage.run(env, fn);
}

export function getCloudflareEnv(): CloudflareRuntimeEnv {
  const fromAsync = runtimeEnvStorage.getStore();
  if (fromAsync) return fromAsync;
  return ((cfWorkersEnv ?? {}) as unknown) as CloudflareRuntimeEnv;
}

export function getEnvVar(name: string): string | undefined {
  const runtime = getCloudflareEnv();
  const runtimeVal = runtime[name];
  if (typeof runtimeVal === "string" && runtimeVal.length > 0) {
    return runtimeVal;
  }
  const procVal = typeof process !== "undefined" ? process.env[name] : undefined;
  return typeof procVal === "string" && procVal.length > 0 ? procVal : undefined;
}

export function getD1Database(): D1Database | undefined {
  const runtime = getCloudflareEnv();
  return runtime.DB;
}

export function getR2Bucket(): R2Bucket | undefined {
  const runtime = getCloudflareEnv();
  return runtime.DOCUMENTS_BUCKET;
}

export function getScanQueue(): Queue<ScanStageMessage> | undefined {
  const runtime = getCloudflareEnv();
  return runtime.SCAN_QUEUE;
}
