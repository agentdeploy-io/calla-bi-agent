import type { McpServerConfig, AgentDeployAgent } from "./types.js";
/**
 * Connect to MCP servers and retrieve tools as AI SDK-compatible tools.
 *
 * This wraps the Cloudflare Agents SDK's built-in MCP client. When called
 * inside a chat agent's onChatMessage handler, it connects to all configured
 * MCP servers and returns their tools merged with any locally-defined tools.
 *
 * @example
 * ```ts
 * export const MyAgent = createChatAgent({
 *   name: "research",
 *   systemPrompt: "You are a research assistant.",
 *   mcpServers: [
 *     { transport: { type: "streamable-http", url: "https://mcp.example.com/mcp", headers: { "api-key": "${MY_KEY}" } } }
 *   ],
 *   async onChatMessage(onFinish) {
 *     const mcpTools = await connectMcp(this, config.mcpServers);
 *     // Use mcpTools in streamText()
 *   }
 * });
 * ```
 */
export declare function connectMcp(agent: AgentDeployAgent, servers: McpServerConfig[]): Promise<Record<string, unknown>>;
/**
 * Close all MCP connections on the agent.
 */
export declare function disconnectMcp(agent: AgentDeployAgent, _name?: string): Promise<void>;
//# sourceMappingURL=mcp.d.ts.map