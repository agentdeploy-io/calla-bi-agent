// ── Chat Agent Factory ──────────────────────────────────────────────────────
// createChatAgent() produces a Durable Object class that wraps AIChatAgent
// with AgentDeploy gateway routing, billing, and telemetry.
import { AIChatAgent } from "@cloudflare/ai-chat";
import { streamText, createUIMessageStream, createUIMessageStreamResponse, convertToModelMessages, stepCountIs } from "ai";
import { useGateway } from "./gateway.js";
import { recordTelemetry, reportUsage } from "./internal/telemetry.js";
import { connectMcp } from "./mcp.js";
function createUsageTracker() {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0, reported: false };
}
function reportTrackedUsage(tracker, ctx, config) {
    if (tracker.reported)
        return;
    tracker.reported = true;
    const usageReport = {
        tokensIn: tracker.promptTokens,
        tokensOut: tracker.completionTokens,
        totalTokens: tracker.totalTokens,
    };
    reportUsage(usageReport);
    recordTelemetry("chat.usage_reported", { ...usageReport, aborted: tracker.completionTokens > 0 && !tracker.reported });
    if (config.onAfterChat) {
        // onAfterChat may be sync (void) or async — normalize to a Promise so we
        // can attach a catch handler without letting hook errors crash the stream
        Promise.resolve(config.onAfterChat(ctx, usageReport)).catch(() => {
            // Don't let after-chat hooks crash the stream
        });
    }
}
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
export function createChatAgent(config) {
    const agentConfig = config;
    const agentTools = config.tools ?? {};
    // NOTE: `implements AgentDeployChatAgent` is intentionally omitted — the
    // upstream `AIChatAgent` base types `messages` as `UIMessage[]` and
    // `onChatMessage` with `StreamTextOnFinishCallback<ToolSet>`, which are not
    // structurally identical to the convenience shapes on the public interface.
    // The factory's return cast below exposes the public interface to users.
    class AgentDeployChatAgentImpl extends AIChatAgent {
        static agentName = agentConfig.name;
        static agentConfig = agentConfig;
        // ── AgentDeploy Platform Methods ──────────────────────────────────────
        __adContext() {
            return {
                deploymentId: AD_DEPLOYMENT_ID,
                userId: AD_USER_ID,
                templateId: AD_TEMPLATE_ID,
                model: AD_MODEL,
                region: AD_REGION,
                gatewayBaseUrl: AD_GATEWAY_BASE_URL,
                env: this.env,
            };
        }
        __adReportUsage(usage) {
            reportUsage(usage);
        }
        __adTelemetry(event, data) {
            recordTelemetry(event, data);
        }
        async callTool(name, input) {
            const tool = agentTools[name];
            if (!tool) {
                throw new Error(`Tool "${name}" not found. Available: ${Object.keys(agentTools).join(", ")}`);
            }
            return tool.execute(input, {
                agent: this,
                env: this.env,
                deploymentId: AD_DEPLOYMENT_ID,
                model: AD_MODEL,
                gatewayBaseUrl: AD_GATEWAY_BASE_URL,
            });
        }
        // ── Chat Handler ──────────────────────────────────────────────────────
        async onChatMessage(onFinish, _options) {
            recordTelemetry("chat.message", { agent: agentConfig.name });
            // Pre-chat hook
            const ctx = this.__adContext();
            if (agentConfig.onBeforeChat) {
                await agentConfig.onBeforeChat(ctx);
            }
            // Usage tracker — ensures we report partial usage even on abort
            const tracker = createUsageTracker();
            // Build tool set: local tools + MCP tools
            const localTools = {};
            for (const [name, tool] of Object.entries(agentTools)) {
                // Wrap in AI SDK tool format
                localTools[name] = {
                    description: tool.description,
                    inputSchema: tool.inputSchema,
                    needsApproval: tool.needsApproval,
                    execute: async (input) => {
                        return tool.execute(input, {
                            agent: this,
                            env: this.env,
                            deploymentId: AD_DEPLOYMENT_ID,
                            model: AD_MODEL,
                            gatewayBaseUrl: AD_GATEWAY_BASE_URL,
                        });
                    },
                };
            }
            // Connect MCP servers for additional tools
            let allTools = { ...localTools };
            if (agentConfig.mcpServers?.length) {
                try {
                    const mcpTools = await connectMcp(this, agentConfig.mcpServers);
                    allTools = { ...allTools, ...mcpTools };
                }
                catch (error) {
                    recordTelemetry("chat.mcp_error", {
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
            }
            // Resolve system prompt
            const systemPrompt = typeof agentConfig.systemPrompt === "function"
                ? await agentConfig.systemPrompt(ctx)
                : agentConfig.systemPrompt;
            // Get model from gateway (routes through platform billing)
            const model = useGateway(agentConfig.model);
            // Convert stored messages to AI SDK format
            const messages = (this.messages ?? []).filter((m) => m.role !== "system");
            const modelMessages = await convertToModelMessages(messages);
            // Stream the response
            const stream = createUIMessageStream({
                execute: async ({ writer }) => {
                    const result = streamText({
                        model,
                        system: systemPrompt,
                        messages: modelMessages,
                        tools: allTools,
                        stopWhen: stepCountIs(agentConfig.maxSteps ?? 10),
                        temperature: agentConfig.temperature,
                        // AI SDK v6 renamed `maxTokens` to `maxOutputTokens`
                        maxOutputTokens: agentConfig.maxTokens,
                        // Track usage incrementally via onChunk — ensures we capture
                        // partial usage even if the stream is aborted by the client
                        onChunk: ({ chunk }) => {
                            // Some providers send usage updates in chunks
                            if (chunk?.usage) {
                                tracker.promptTokens = chunk.usage.promptTokens ?? tracker.promptTokens;
                                tracker.completionTokens = chunk.usage.completionTokens ?? tracker.completionTokens;
                                tracker.totalTokens = chunk.usage.totalTokens ?? tracker.totalTokens;
                            }
                        },
                        onError: (error) => {
                            // Stream errored — report whatever usage we have so far
                            recordTelemetry("chat.stream_error", {
                                error: error?.error instanceof Error ? error.error.message : String(error?.error),
                                partialUsage: {
                                    tokensIn: tracker.promptTokens,
                                    tokensOut: tracker.completionTokens,
                                },
                            });
                            reportTrackedUsage(tracker, ctx, agentConfig);
                        },
                        onFinish: async (result) => {
                            // Normal completion — update tracker with final usage.
                            // AI SDK v6 types usage as LanguageModelUsage (inputTokens/
                            // outputTokens); widen it so the legacy promptTokens/
                            // completionTokens fields (still sent by some providers)
                            // remain readable.
                            const usage = (result.usage ?? {});
                            tracker.promptTokens = usage.promptTokens ?? usage.inputTokens ?? tracker.promptTokens;
                            tracker.completionTokens = usage.completionTokens ?? usage.outputTokens ?? tracker.completionTokens;
                            tracker.totalTokens = usage.totalTokens ?? tracker.totalTokens;
                            // Report usage (idempotent — safe even if onError already fired)
                            reportTrackedUsage(tracker, ctx, agentConfig);
                            recordTelemetry("chat.complete", {
                                tokensIn: tracker.promptTokens,
                                tokensOut: tracker.completionTokens,
                                totalTokens: tracker.totalTokens,
                            });
                            await onFinish(result);
                        },
                    });
                    writer.merge(result.toUIMessageStream());
                },
                onError: (error) => {
                    // Top-level stream error (e.g., client disconnect) — report partial usage
                    const err = error?.error;
                    recordTelemetry("chat.aborted", {
                        error: err instanceof Error ? err.message : "stream aborted",
                        partialUsage: {
                            tokensIn: tracker.promptTokens,
                            tokensOut: tracker.completionTokens,
                        },
                    });
                    reportTrackedUsage(tracker, ctx, agentConfig);
                    // The stream writer expects the onError hook to return the error
                    // message that is surfaced to the client.
                    return "stream aborted";
                },
            });
            // Use the AI SDK helper to convert the UIMessageStream into a proper
            // SSE-formatted Response that AIChatAgent can read.
            return createUIMessageStreamResponse({
                stream,
                headers: {
                    "X-AD-Deployment": AD_DEPLOYMENT_ID,
                },
            });
        }
    }
    return AgentDeployChatAgentImpl;
}
//# sourceMappingURL=chat-agent.js.map