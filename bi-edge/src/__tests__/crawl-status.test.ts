import { afterEach, expect, it, vi } from "vitest";
vi.mock("@agentdeploy-io/edge-sdk", () => ({ createHandler: vi.fn(), createAgent: vi.fn() }));
import worker, { type Env } from "../index.js";

const poll = (env: Partial<Env>, method = "GET") => worker.fetch(
  new Request("https://agent.invalid/cmd/crawl-status", { method }),
  env as Env, {} as ExecutionContext,
);

afterEach(() => { vi.unstubAllGlobals(); });

it("polls beyond the facet budget without opening the Durable Object", async () => {
  const outbound = vi.fn(async () => Response.json({ phase: "idle" }));
  vi.stubGlobal("fetch", outbound);
  for (let i = 0; i < 105; i++) {
    const response = await poll({ AD_HYBRID_SYNC_SECRET: "test-pair", AD_CORE_URL: "https://paired.invalid/", CORE_URL: "https://unused.invalid" });
    expect(await response.json()).toEqual({ available: true, phase: "idle" });
  }
  expect(outbound).toHaveBeenCalledTimes(105);
  expect(outbound).toHaveBeenCalledWith("https://paired.invalid/status", expect.objectContaining({ redirect: "manual" }));
});

it("distinguishes missing configuration from a failed Core", async () => {
  const outbound = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", outbound);
  expect((await poll({}, "POST")).status).toBe(405);
  expect(await (await poll({})).json()).toEqual({ available: false, error: "CORE_URL not configured" });
  expect(await (await poll({ CORE_URL: "https://legacy.invalid" })).json()).toEqual({ available: false, error: "core 503" });
  expect(outbound).toHaveBeenCalledTimes(1);
});

it("reads the scraper list directly from the paired Core without opening a facet", async () => {
  const outbound = vi.fn(async () => Response.json({ scrapers: [] }));
  vi.stubGlobal("fetch", outbound);
  const response = await worker.fetch(new Request("https://agent.invalid/cmd/scrapers"),
    { AD_HYBRID_SYNC_SECRET: "test-pair", AD_CORE_URL: "https://paired.invalid" } as Env, {} as ExecutionContext);
  expect(await response.json()).toEqual({ scrapers: [] });
  expect(outbound).toHaveBeenCalledWith("https://paired.invalid/v1/scrapers", expect.objectContaining({ method: "GET" }));
});
