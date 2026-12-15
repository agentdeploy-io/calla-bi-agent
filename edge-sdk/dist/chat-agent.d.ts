import type { ChatAgentConfig, AgentDeployChatAgent } from "./types.js";
/**
 * Creates a Durable Object class for a chat agent backed by AIChatAgent.
 *
 * The returned class extends @cloudflare/ai-chat's `AIChatAgent` and
 * automatically:
 *   - Routes LLM calls through the AgentDeploy gateway via useGateway()
 *   - Persists chat messages in the Durable Object's SQLite
 *   - Supports streaming responses via the Vercel AI SDK
 *   - Merges local tools with MCP server tools
 *   - Reports token usage to the platform for billing
 *
 * @example
 * ```ts
 * import { createChatAgent, createHandler, defineTool } from "@agentdeploy-io/edge-sdk";
 * import { z } from "zod";
 *
 * const getTime = defineTool({
 *   description: "Get the current time",
 *   inputSchema: z.object({ timezone: z.string().optional() }),
 *   execute: async () => ({ time: new Date().toISOString() }),
 * });
 *
 * export const Chat = createChatAgent({
 *   name: "chat",
 *   systemPrompt: "You are a helpful assistant.",
 *   tools: { getTime },
 *   maxSteps: 10,
 * });
 *
 * export default createHandler(Chat);
 * ```
 */
export declare function createChatAgent(config: ChatAgentConfig): (new (state: DurableObjectState, env: Record<string, unknown>) => AgentDeployChatAgent);
//# sourceMappingURL=chat-agent.d.ts.map