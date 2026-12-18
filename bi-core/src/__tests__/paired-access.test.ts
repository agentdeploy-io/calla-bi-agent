import { expect, it } from "vitest";
import { allowsCoreRequest } from "../paired-access.js";

it("requires the exact paired credential for managed Core", () => {
  const env = { DEPLOYMENT_ID: "67", AD_HYBRID_SYNC_SECRET: "pair-a" };
  for (const header of [undefined, "", "pair-b", "pair-a, pair-a", "pair-a "]) {
    expect(allowsCoreRequest(env, header)).toBe(false);
  }
  expect(allowsCoreRequest(env, "pair-a")).toBe(true);
  expect(allowsCoreRequest({ DEPLOYMENT_ID: "67" })).toBe(false);
  expect(allowsCoreRequest({ AD_EDGE_GATE_URL: "https://gate.invalid" }, "test")).toBe(false);
  expect(allowsCoreRequest({})).toBe(true);
});
