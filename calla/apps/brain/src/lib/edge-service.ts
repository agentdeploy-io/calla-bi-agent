/** Only the server-configured edge origin may receive the callback key. */
export function edgeServiceHeaders(url: string): Record<string, string> {
  const key = process.env.CALLA_EDGE_TOKEN;
  const endpoint = process.env.CALLA_EDGE_URL;
  if (!key || !endpoint || new URL(url).origin !== new URL(endpoint).origin) return {};
  return { "X-Calla-Token": key };
}
