// ── Edge MCP server (MCP 2026-07-28 stateless spec) ──────────────────────────
//
// Exposes an agent's guarded tools as a stateless MCP server running directly
// in the Worker — no Durable Object, no session, no stdio. Each request builds
// a fresh server instance, so any request can land on any instance.
//
// The generated worker calls this from its onRequest:
//
//   const adMcpFetch = createEdgeMcpRoute({ serverName, version, tools });
//   ...
//   async onRequest(request) {
//     if (url.pathname.endsWith("/mcp")) return adMcpFetch(this, request);
//   }
//
// Auth: the platform's edge-JWT gate wraps the whole worker before onRequest,
// so /mcp inherits it. External MCP clients (Cursor, Claude Desktop via
// mcp-remote, the agent CLI) present the same Bearer token.
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
export { McpServer } from "@modelcontextprotocol/server";
export { createMcpHandler } from "agents/mcp/server";
function toolResultFrom(value) {
    const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
    return { content: [{ type: "text", text: text.slice(0, 100_000) }] };
}
export function createEdgeMcpRoute(opts) {
    return function adMcpFetch(ad, request) {
        const url = new URL(request.url);
        const server = new McpServer({
            name: opts.serverName,
            version: opts.version,
        });
        for (const t of opts.tools) {
            // @ts-expect-error — MCP SDK's own zod version types its shapes
            // differently from the consumer's; the shape is validated at runtime
            // via Standard Schema.
            server.registerTool(t.name, {
                description: t.description,
                inputSchema: t.inputSchema,
            }, async (args) => {
                try {
                    return toolResultFrom(await ad.callTool(t.name, args ?? {}));
                }
                catch (e) {
                    return {
                        isError: true,
                        content: [
                            { type: "text", text: `tool ${t.name} failed: ${String(e.message || e)}` },
                        ],
                    };
                }
            });
        }
        const handler = createMcpHandler(() => server, {
            route: url.pathname,
            corsOptions: false,
            allowedOriginHostnames: "*",
        });
        return handler.fetch(request);
    };
}
//# sourceMappingURL=mcp-server.js.map