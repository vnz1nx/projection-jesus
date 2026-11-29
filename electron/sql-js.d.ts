declare module 'sql.js' {
  export type BindParams =
    | Record<string, string | number | Uint8Array | null>
    | Array<string | number | Uint8Array | null>
    | null;

  export interface Statement {
    bind(values?: BindParams): boolean;
    step(): boolean;
    get(params?: BindParams): Array<string | number | Uint8Array | null>;
    getAsObject(params?: BindParams): Record<string, string | number | Uint8Array | null>;
    run(values?: BindParams): void;
    reset(): void;
    freemem(): void;
    free(): boolean;
  }

  export interface QueryExecResult {
    columns: string[];
    values: Array<Array<string | number | Uint8Array | null>>;
  }

  export interface Database {
    run(sql: string, params?: BindParams): Database;
    exec(sql: string, params?: BindParams): QueryExecResult[];
    prepare(sql: string, params?: BindParams): Statement;
    export(): Uint8Array;
    close(): void;
    getRowsModified(): number;
  }

  export interface SqlJsConfig {
    locateFile?: (filename: string, prefix?: string) => string;
    wasmBinary?: ArrayBuffer | Uint8Array;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => Database;
  }

  export default function initSqlJs(config?: SqlJsConfig): Promise<SqlJsStatic>;
}
