import type { AgentHandler, AgentDeployAgent } from "./types.js";
/**
 * Creates a worker fetch handler that routes requests to agents.
 *
 * This should be used as the default export of your worker entry point.
 * It handles:
 *   - CORS preflight (OPTIONS) requests
 *   - Routing to agents via the Agents SDK's routeAgentRequest()
 *   - Health check endpoints required by the platform
 *   - 404 responses for unknown routes
 *
 * All responses include CORS headers for browser compatibility.
 *
 * @example
 * ```ts
 * import { createChatAgent, createHandler } from "@agentdeploy-io/edge-sdk";
 *
 * export const Support = createChatAgent({ name: "support", ... });
 * export const Sales = createChatAgent({ name: "sales", ... });
 *
 * export default createHandler(Support, Sales);
 * ```
 */
export declare function createHandler(...agentClasses: Array<{
    new (...args: unknown[]): AgentDeployAgent;
}>): AgentHandler;
//# sourceMappingURL=handler.d.ts.map