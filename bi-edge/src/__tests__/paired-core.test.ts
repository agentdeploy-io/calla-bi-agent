import { afterEach, expect, it, vi } from "vitest";
import { fetchCore } from "../paired-core.js";
const env = { AD_CORE_URL: "https://core.invalid", AD_HYBRID_SYNC_SECRET: "pair-a", CORE_URL: "https://other.invalid" };
afterEach(() => { vi.unstubAllGlobals(); });
it("sends the pairing only to its own Core and refuses redirects", async () => {
  const send = vi.fn(async (_url: string, _init: RequestInit) => Response.redirect("https://other.invalid"));
  vi.stubGlobal("fetch", send);
  const response = await fetchCore(env, "/v1/handoff", { method: "POST", headers: { "X-AD-Sync": "wrong" } });
  expect(response.status).toBe(302);
  const [url, init] = send.mock.calls[0]!;
  expect(url).toBe("https://core.invalid/v1/handoff");
  expect(init.redirect).toBe("manual");
  expect(new Headers(init.headers).get("X-AD-Sync")).toBe("pair-a");
});
it("refuses a credential with a missing or untrusted origin", () => {
  vi.stubGlobal("fetch", vi.fn());
  expect(() => fetchCore(env, "//other.invalid")).toThrow();
  expect(() => fetchCore({ ...env, AD_CORE_URL: undefined }, "/status")).toThrow();
  expect(() => fetchCore({ ...env, AD_CORE_URL: "http://core.invalid" }, "/status")).toThrow();
  expect(() => fetchCore({ AD_CORE_URL: env.AD_CORE_URL }, "/status")).toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
