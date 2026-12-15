// ── @agentdeploy-io/edge-sdk ───────────────────────────────────────────────────
// Build AI agents on Cloudflare's edge with AgentDeploy billing, telemetry,
// and gateway integration.
//
// This package wraps the Cloudflare Agents SDK (agents + @cloudflare/ai-chat)
// and the Vercel AI SDK (ai) with AgentDeploy platform integrations:
//
//   - createAgent()      → General-purpose Durable Object agent
//   - createChatAgent()  → Chat agent with AIChatAgent streaming
//   - defineTool()       → Typed tool factory with telemetry
//   - useGateway()       → LLM gateway integration (billing + routing)
//   - useSecrets()       → Typed secret access
//   - connectMcp()       → MCP server connection
//   - createHandler()    → Worker entry point with agent routing
// Agent factories
export { createAgent } from "./agent.js";
export { createChatAgent } from "./chat-agent.js";
// Tool definition
export { defineTool } from "./tool.js";
// Gateway integration
export { useGateway, gatewayUrl, gatewayHeaders, gatewayFetchWithBackoff, parseLlmJson } from "./gateway.js";
export { RUNTIME_ERROR_CODES, RuntimeApiError, gatewayErrorFromResponse, runtimeErrorResponse, runtimeErrorFromStackText, customerMessageFor, statusFor, } from "./runtime-error.js";
// Secret access
export { useSecrets, hasSecret, getSecret } from "./secrets.js";
// MCP integration
export { connectMcp, disconnectMcp } from "./mcp.js";
export { createEdgeMcpRoute, McpServer, createMcpHandler } from "./mcp-server.js";
// Handler factory
export { createHandler } from "./handler.js";
//# sourceMappingURL=index.js.map