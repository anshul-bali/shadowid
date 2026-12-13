declare module "oracledb" {
  export const CLOB: number;
  export const OUT_FORMAT_OBJECT: number;
  export let fetchAsString: number[];
  export let outFormat: number;

  export interface ExecuteResult<T = Record<string, unknown>> {
    rows?: T[];
    rowsAffected?: number;
  }

  export interface Connection {
    callTimeout?: number;
    execute<T = Record<string, unknown>>(
      sql: string,
      bindParams?: Record<string, unknown> | unknown[]
    ): Promise<ExecuteResult<T>>;
    commit(): Promise<void>;
    rollback(): Promise<void>;
    close(): Promise<void>;
  }

  export interface Pool {
    getConnection(): Promise<Connection>;
    close(drainTime?: number): Promise<void>;
  }

  export interface PoolAttributes {
    user: string;
    password: string;
    connectString: string;
    configDir?: string;
    walletLocation?: string;
    walletPassword?: string;
    poolMin?: number;
    poolMax?: number;
    poolIncrement?: number;
    poolTimeout?: number;
    connectTimeout?: number;
  }

  export function createPool(attrs: PoolAttributes): Promise<Pool>;
  export function getConnection(attrs: PoolAttributes): Promise<Connection>;
}
