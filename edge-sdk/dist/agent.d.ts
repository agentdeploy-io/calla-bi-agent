import type { AgentConfig, AgentDeployAgent } from "./types.js";
/**
 * Creates a Durable Object class for a general-purpose agent.
 *
 * The returned class extends the Cloudflare Agents SDK `Agent` class and
 * automatically:
 *   - Routes LLM calls through the AgentDeploy gateway (billing + metering)
 *   - Records telemetry events (start, request, tool calls)
 *   - Provides typed secret access via useSecrets()
 *   - Supports scheduling via the Agents SDK
 *   - Supports MCP tool servers
 *
 * The class should be exported from your worker entry point:
 *
 * @example
 * ```ts
 * import { createAgent, createHandler } from "@agentdeploy-io/edge-sdk";
 *
 * export const Monitor = createAgent({
 *   name: "monitor",
 *   onStart() {
 *     this.scheduleEvery("0 * * * *", "hourlyCheck");
 *   },
 *   async onSchedule(task) {
 *     if (task.name === "healthCheck") {
 *       // Check uptime, send alerts...
 *     }
 *   },
 * });
 *
 * export default createHandler(Monitor);
 * ```
 */
export declare function createAgent<TState = Record<string, unknown>>(config: AgentConfig<TState>): (new (state: DurableObjectState, env: Record<string, unknown>) => AgentDeployAgent<TState>);
//# sourceMappingURL=agent.d.ts.map