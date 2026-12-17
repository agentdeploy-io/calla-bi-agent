import { afterEach, expect, it, vi } from "vitest";
import { EngineEvents } from "../engine-events.js";

afterEach(() => { vi.unstubAllGlobals(); });

function request(origin = "https://app.invalid") {
  return new Request("https://app.invalid/cmd/events", { headers: { Origin: origin, Upgrade: "websocket" } });
}

it("rejects cross-origin upgrades and non-socket requests before accepting", () => {
  const events = new EngineEvents();
  expect(events.connect(request("https://other.invalid")).status).toBe(403);
  expect(events.connect(new Request("https://app.invalid/cmd/events")).status).toBe(426);
});

it("sends invalidations only to connected clients of the same deployment", () => {
  class Peer extends EventTarget {
    accept = vi.fn();
    send = vi.fn();
    close = vi.fn();
  }
  const server = new Peer();
  vi.stubGlobal("WebSocketPair", class { 0 = new Peer(); 1 = server; });
  // Node's Response rejects the Workers-only 101 status.
  vi.stubGlobal("Response", class { constructor(_body: unknown, public init: unknown) {} });
  const events = new EngineEvents();
  events.connect(request());
  for (const data of ["subscribe", "ping"]) server.dispatchEvent(new MessageEvent("message", { data }));
  new EngineEvents().changed();
  events.changed();
  server.dispatchEvent(new Event("close"));
  events.changed();
  expect(server.send.mock.calls).toEqual([["ready"], ["pong"], ["changed"]]);
});
