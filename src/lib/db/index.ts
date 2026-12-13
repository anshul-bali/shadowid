import { OracleDataStore } from "./oracle";
import type { DataStore } from "./interface";

let instance: DataStore | null = null;

/**
 * Returns the configured DataStore singleton.
 * Runtime always uses OracleDataStore (node-oracledb thin mode + mTLS).
 * Automated tests may inject a MemoryTestStore via setDataStoreForTesting().
 */
export function getDataStore(): DataStore {
  if (!instance) {
    instance = new OracleDataStore();
  }
  return instance;
}

export function setDataStoreForTesting(store: DataStore | null) {
  if (process.env.NODE_ENV === "production" && !process.env.VITEST) {
    throw new Error("Test store injection is forbidden in production runtime");
  }
  instance = store;
}

export type { DataStore } from "./interface";
