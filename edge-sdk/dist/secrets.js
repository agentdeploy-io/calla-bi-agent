// ── Secret Access ───────────────────────────────────────────────────────────
// Provides typed access to secrets injected by the AgentDeploy platform.
/**
 * Detects if we're running in a local development environment (wrangler dev).
 * In local dev, AD_DEPLOYMENT_ID is either undefined or set to a stub value.
 */
function isLocalDev() {
    try {
        const deploymentId = globalThis.AD_DEPLOYMENT_ID;
        return !deploymentId || deploymentId === "local-dev" || deploymentId === "";
    }
    catch {
        return false;
    }
}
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
export function useSecrets(env) {
    const localDev = isLocalDev();
    return new Proxy({}, {
        get(_target, key) {
            const val = env[key];
            if (val === undefined || val === null) {
                const msg = `Secret "${key}" is not configured. Set it in the AgentDeploy dashboard under Deployment > Secrets, or add it to .dev.vars for local development.`;
                if (localDev) {
                    console.warn(`[AgentDeploy] ${msg}`);
                    return undefined;
                }
                throw new Error(msg);
            }
            return val;
        },
        has(_target, key) {
            return key in env;
        },
        ownKeys() {
            return Object.keys(env).filter((k) => typeof env[k] === "string");
        },
        getOwnPropertyDescriptor(_target, key) {
            if (key in env && typeof env[key] === "string") {
                return {
                    enumerable: true,
                    configurable: true,
                    writable: false,
                    value: env[key],
                };
            }
            return undefined;
        },
    });
}
/**
 * Check if a secret is configured without throwing.
 */
export function hasSecret(env, key) {
    const val = env[key];
    return val !== undefined && val !== null && val !== "";
}
/**
 * Get a secret value with a fallback.
 */
export function getSecret(env, key, fallback = "") {
    const val = env[key];
    if (val === undefined || val === null || val === "") {
        return fallback;
    }
    return val;
}
//# sourceMappingURL=secrets.js.map