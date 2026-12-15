/**
 * Platform hybrid pairing (AgentDeploy-managed deployments).
 *
 * The control plane provisions the core machine with:
 *   AD_EDGE_GATE_URL      — the trusted gate of the paired edge Worker
 *   AD_EDGE_INGRESS_KEY   — X-AD-Pilot-Ingress value the gate requires
 *   AD_HYBRID_SYNC_SECRET — per-job token the edge verifies as X-AD-Sync
 *
 * Standalone / local dev keeps the legacy SYNC_URL + SYNC_SECRET pair.
 * The platform values win whenever AD_EDGE_GATE_URL is set.
 */
export interface EdgeSyncTarget {
  /** Full URL the core POSTs lead batches to (…/inbound/sync). */
  url: string;
  /** Value for the X-AD-Sync header. */
  secret: string;
  /** Value for the X-AD-Pilot-Ingress header (platform gate), or "" (direct). */
  ingressKey: string;
}

export function edgeSyncTarget(env: NodeJS.ProcessEnv = process.env): EdgeSyncTarget {
  const gate = (env["AD_EDGE_GATE_URL"] ?? "").trim();
  if (gate) {
    return {
      url: `${gate.replace(/\/$/, "")}/inbound/sync`,
      secret: (env["AD_HYBRID_SYNC_SECRET"] ?? "").trim(),
      ingressKey: (env["AD_EDGE_INGRESS_KEY"] ?? "").trim(),
    };
  }
  return {
    url: (env["SYNC_URL"] ?? "").trim(),
    secret: (env["SYNC_SECRET"] ?? "").trim(),
    ingressKey: "",
  };
}
