import type { z } from "zod";
import type { AgentDeployTool, ToolContext } from "./types.js";
/**
 * Define a tool that agents can call.
 *
 * Tools are functions with typed inputs (validated via Zod) that agents
 * can invoke during chat conversations or autonomous task execution.
 * The SDK wraps each tool call with telemetry automatically and validates
 * the input against the Zod schema before calling the execute function.
 *
 * @example
 * ```ts
 * import { defineTool } from "@agentdeploy-io/edge-sdk";
 * import { z } from "zod";
 *
 * const checkInventory = defineTool({
 *   description: "Check product inventory by SKU",
 *   inputSchema: z.object({ sku: z.string() }),
 *   execute: async ({ sku }, ctx) => {
 *     const res = await fetch(`https://api.example.com/inventory/${sku}`);
 *     return res.json();
 *   },
 * });
 * ```
 */
export declare function defineTool<TInput, TOutput>(def: {
    description: string;
    inputSchema: z.ZodType<TInput>;
    execute: (input: TInput, ctx: ToolContext) => Promise<TOutput>;
    needsApproval?: boolean;
}): AgentDeployTool<TInput, TOutput>;
//# sourceMappingURL=tool.d.ts.map