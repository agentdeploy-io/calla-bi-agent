import { timingSafeEqual } from "node:crypto";

// Standalone installations can opt in. Managed deployments always fail closed.
export function allowsCoreRequest(env: NodeJS.ProcessEnv, supplied?: string): boolean {
  const expected = env["AD_HYBRID_SYNC_SECRET"]?.trim();
  if (!expected) return !(env["DEPLOYMENT_ID"] || env["AD_EDGE_GATE_URL"] || env["AD_CONTROL_PLANE_URL"]);
  if (!supplied) return false;
  const token = Buffer.from(supplied);
  const reference = Buffer.from(expected);
  return token.length === reference.length && timingSafeEqual(token, reference);
}
