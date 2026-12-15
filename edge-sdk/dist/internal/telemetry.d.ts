export interface UsageReport {
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
}
export interface TelemetryEvent {
    event: string;
    deploymentId: string;
    timestamp: string;
    data?: Record<string, unknown>;
}
/**
 * Report token usage to the AgentDeploy platform.
 *
 * This sends SDK-observed usage as a SECONDARY telemetry signal. The
 * gateway already metered tokens authoritatively when the LLM response
 * passed through it, so this does NOT double-bill.
 *
 * Called automatically by the chat agent after each completion, and
 * also on stream abort/error via the StreamUsageTracker.
 */
export declare function reportUsage(usage: UsageReport): void;
/**
 * Record a telemetry event.
 */
export declare function recordTelemetry(event: string, data?: Record<string, unknown>): void;
//# sourceMappingURL=telemetry.d.ts.map