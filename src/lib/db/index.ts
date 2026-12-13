import { getD1Database, getEnvVar } from "@/lib/cf-env";
import { D1DataStore } from "./d1";
import type { DataStore } from "./interface";
import { MemoryTestStore } from "./memory-test";

export type { DataStore } from "./interface";

let overrideStore: DataStore | null = null;

export function setDataStoreForTesting(store: DataStore | null): void {
  overrideStore = store;
}

export function getDataStore(): DataStore {
  if (overrideStore) return overrideStore;

  const d1 = getD1Database();
  if (d1) {
    return new D1DataStore(d1);
  }

  if (getEnvVar("VITEST")) {
    return new MemoryTestStore();
  }

  throw new Error(
    "Cloudflare D1 binding (env.DB) is not available. Configure d1_databases in wrangler.jsonc or inject a DataStore in tests."
  );
}
