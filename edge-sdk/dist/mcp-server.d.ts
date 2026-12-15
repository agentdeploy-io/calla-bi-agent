export { McpServer } from "@modelcontextprotocol/server";
export { createMcpHandler } from "agents/mcp/server";
export interface EdgeMcpToolDef {
    name: string;
    description: string;
    /**
     * Zod raw shape for the tool input (e.g. { q: z.string() }) — the format
     * `McpServer.registerTool` expects. Typed loosely because the MCP SDK's
     * zod version differs from the consumer's; validated at runtime via
     * Standard Schema.
     */
    inputSchema: Record<string, any>;
}
export interface EdgeMcpRouteOptions {
    serverName: string;
    version: string;
    /** Guarded tools to expose (names must exist in the agent's toolset). */
    tools: EdgeMcpToolDef[];
}
export interface EdgeMcpAgentLike {
    callTool(name: string, input: unknown): Promise<unknown>;
}
export declare function createEdgeMcpRoute(opts: EdgeMcpRouteOptions): (ad: EdgeMcpAgentLike, request: Request) => Promise<Response>;
//# sourceMappingURL=mcp-server.d.ts.map