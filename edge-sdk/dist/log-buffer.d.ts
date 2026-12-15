export interface WorkerLogEntry {
    /** Stable id used for idempotent ingestion (uuid, restart-safe). */
    id: string;
    /** ISO timestamp of the request. */
    ts: string;
    level: "info" | "warn" | "error";
    method: string;
    path: string;
    status: number;
    durMs: number;
}
export declare function recordRequest(method: string, path: string, status: number, durMs: number): void;
export declare function readLogBuffer(): {
    seq: number;
    logs: WorkerLogEntry[];
};
//# sourceMappingURL=log-buffer.d.ts.map