/**
 * Access secrets bound to this deployment via the AgentDeploy platform.
 *
 * Secrets are injected through Cloudflare Workers Secrets API and appear
 * as properties on the `env` object. This helper provides a typed proxy
 * that throws descriptive errors when a secret is missing.
 *
 * In local development (wrangler dev), missing secrets produce a console
 * warning instead of throwing, so developers can iterate without setting
 * up all secrets in `.dev.vars` first.
 *
 * @example
 * ```ts
 * export const MyAgent = createAgent({
 *   name: "my-agent",
 *   async onStart() {
 *     const secrets = useSecrets<{ STRIPE_KEY: string; SLACK_URL?: string }>(this.env);
 *     const stripe = Stripe(secrets.STRIPE_KEY);
 *   },
 * });
 * ```
 *
 * @param env - The environment bindings object (this.env in agent methods)
 */
export declare function useSecrets<T extends Record<string, string>>(env: Record<string, unknown>): T;
/**
 * Check if a secret is configured without throwing.
 */
export declare function hasSecret(env: Record<string, unknown>, key: string): boolean;
/**
 * Get a secret value with a fallback.
 */
export declare function getSecret(env: Record<string, unknown>, key: string, fallback?: string): string;
//# sourceMappingURL=secrets.d.ts.map