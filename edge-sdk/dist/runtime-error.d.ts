export declare const RUNTIME_ERROR_CODES: {
    readonly VALIDATION_ERROR: "VALIDATION_ERROR";
    readonly NOT_FOUND: "NOT_FOUND";
    readonly AUTH_REQUIRED: "AUTH_REQUIRED";
    readonly QUOTA_EXCEEDED: "QUOTA_EXCEEDED";
    readonly SANDBOX_WEEKLY_CAP: "SANDBOX_WEEKLY_CAP";
    readonly METERING_UNAVAILABLE: "METERING_UNAVAILABLE";
    readonly GATEWAY_TIMEOUT: "GATEWAY_TIMEOUT";
    readonly GATEWAY_UNAVAILABLE: "GATEWAY_UNAVAILABLE";
    readonly LLM_OUTPUT_INVALID: "LLM_OUTPUT_INVALID";
    readonly UNEXPECTED_ERROR: "UNEXPECTED_ERROR";
};
export type RuntimeErrorCode = (typeof RUNTIME_ERROR_CODES)[keyof typeof RUNTIME_ERROR_CODES];
export declare class RuntimeApiError extends Error {
    readonly code: RuntimeErrorCode;
    readonly httpStatus: number;
    readonly customerMessage: string;
    /** Machine details (gateway body, counts, etc.) — never shown to customers. */
    readonly details?: Record<string, unknown>;
    constructor(code: RuntimeErrorCode, details?: Record<string, unknown>, originalMessage?: string);
}
export declare function customerMessageFor(code: RuntimeErrorCode): string;
export declare function statusFor(code: RuntimeErrorCode): number;
/**
 * Map a failed gateway response to a RuntimeApiError. Parses the service's
 * structured error body ({ error: { code, message, details } }) so quota
 * failures surface their real cause; falls back to status-based mapping.
 */
export declare function gatewayErrorFromResponse(res: Response, path: string): Promise<RuntimeApiError>;
/**
 * Build the customer-facing JSON error response. The raw error (stack,
 * code, details) is logged first — the customer only receives code + message.
 */
export declare function runtimeErrorResponse(err: unknown, deploymentId: string | number | undefined): Response;
/**
 * The base partyserver fetch swallows thrown errors and responds
 * `new Response(err.stack, { status: 500 })` — no content-type, body is the
 * raw stack. Detect that shape and convert it back to structured,
 * customer-safe JSON (recovering the code from the `[CODE]` message prefix
 * when present). The full stack is logged for developers.
 */
export declare function runtimeErrorFromStackText(text: string, deploymentId: string | number | undefined, originalStatus: number): Response;
//# sourceMappingURL=runtime-error.d.ts.map