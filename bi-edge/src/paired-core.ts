type Pairing = { AD_CORE_URL?: unknown; AD_HYBRID_SYNC_SECRET?: unknown; CORE_URL?: unknown };

// The platform credential must never reach a seller override or redirect.
export function fetchCore(env: Pairing, path: string, init: RequestInit = {}) {
  const origin = new URL(String(env.AD_CORE_URL ?? env.CORE_URL));
  const target = new URL(path, origin);
  if (!path.startsWith("/") || target.origin !== origin.origin || target.username || target.password) {
    throw new Error("Invalid Core destination");
  }
  const headers = new Headers(init.headers);
  headers.delete("X-AD-Sync");
  if (env.AD_CORE_URL || env.AD_HYBRID_SYNC_SECRET) {
    const secret = env.AD_HYBRID_SYNC_SECRET;
    if (!env.AD_CORE_URL || origin.protocol !== "https:" || typeof secret !== "string" || !secret.trim()) {
      throw new Error("Incomplete Core pairing");
    }
    headers.set("X-AD-Sync", secret.trim());
  }
  return fetch(target.href, { ...init, headers, redirect: "manual" });
}
