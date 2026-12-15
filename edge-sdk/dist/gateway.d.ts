import type { LanguageModel } from "ai";
/**
 * Creates an AI SDK model instance that routes through the AgentDeploy gateway.
 *
 * All LLM calls go through `${AD_GATEWAY_BASE_URL}/v1/chat/completions`,
 * which handles:
 *   - Token metering and billing
 *   - Provider routing (OpenRouter, etc.)
 *   - Rate limiting
 *   - Deployment authentication (per-deployment API key)
 *
 * The gateway authenticates via the per-deployment AD_GATEWAY_API_KEY secret
 * (injected by the platform at provision time). The platform also injects the
 * other AD_* constants at deploy time.
 *
 * @example
 * ```ts
 * import { useGateway } from "@agentdeploy-io/edge-sdk";
 * import { streamText } from "ai";
 *
 * const model = useGateway();
 * const result = streamText({ model, prompt: "Hello" });
 * ```
 *
 * @param modelName - Optional model override. Defaults to the deployment's
 *   configured model (AD_MODEL). The platform may override this.
 * @param env - Optional environment object for runtime model selection.
 *   Supports AD_MODEL, AD_GATEWAY_BASE_URL, AD_GATEWAY_API_KEY overrides.
 *   Useful for development (.dev.vars) and dynamic model switching.
 */
export declare function useGateway(modelName?: string, env?: Record<string, unknown>): LanguageModel;
/**
 * Returns the raw gateway base URL for custom fetch calls.
 *
 * @example
 * ```ts
 * const url = `${gatewayUrl()}/v1/chat/completions`;
 * const res = await fetch(url, { ... });
 * ```
 */
export declare function gatewayUrl(env?: Record<string, unknown>): string;
/**
 * Returns deployment headers for manual gateway calls. Sends the real
 * Authorization bearer when a per-deployment key is bound; X-AD-Deployment
 * stays for routing/observability (it is NOT an authenticator).
 */
export declare function gatewayHeaders(env?: Record<string, unknown>): Record<string, string>;
export declare function gatewayFetchWithBackoff(path: string, init: RequestInit, options?: {
    maxRetries?: number;
    maxWaitSeconds?: number;
    env?: Record<string, unknown>;
}): Promise<Response>;
/**
 * Normalize an LLM chat-completion response into a parsed JSON value.
 *
 * Accepts either the full response body (gateway `{ data: {...} }` envelope or
 * raw OpenAI shape) or an already-extracted message object. Handles the
 * real-world shapes in one pass:
 *   1. Unwraps the gateway's `{ data: {...} }` envelope (raw bodies pass
 *      through untouched).
 *   2. Thinking models may leave `content` empty and answer in
 *      `reasoning_content` — falls back to it.
 *   3. Models frequently wrap "ONLY JSON" output in a ```json ... ```
 *      markdown fence — strips the fence before parsing.
 *
 * Returns the parsed value on success, or `{ response: <raw text> }` when the
 * text is not valid JSON so callers always get an object back.
 */
export declare function parseLlmJson(body: unknown): Record<string, unknown>;
//# sourceMappingURL=gateway.d.ts.map