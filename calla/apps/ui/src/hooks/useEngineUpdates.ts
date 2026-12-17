import { visiblePoll } from "@/lib/visible-poll";
import { useEffect } from "react";
import { acquireManager } from "@/lib/ws-registry";

type Refresh = (signal: AbortSignal, quiet: boolean) => Promise<void>;

// Only engine-backed snapshots subscribe here. An unrelated /events socket
// being open says nothing about whether this deployment can deliver updates.
export function useEngineUpdates(id: string | null | undefined, refresh: Refresh) {
  useEffect(() => {
    if (!id) return;
    // A legacy engine explicitly lacks the subscription endpoint.
    if (window.__CALLA_CONFIG__?.ENGINE_EVENTS === false) {
      let initial = true;
      return visiblePoll(async signal => {
        await refresh(signal,!initial);
        if (!signal.aborted) initial = false;
      },30000,0);
    }
    let suspended = false;
    let stop: (() => void) | undefined;
    function start() {
      if (suspended || stop || document.hidden || !navigator.onLine) return;
      const url = new URL(`/d/${encodeURIComponent(id!)}/cmd/events`, location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const controller = new AbortController();
      const { signal } = controller;
      const { manager, release } = acquireManager(url.href, () => ({
        url: url.href,
        label: "engine",
        heartbeat: { pingText: "ping", isPong: (text) => text === "pong" },
        backoff: { baseMs: 2000, maxMs: 60000, jitter: "equal" },
        queue: { enabled: false },
        onMessage() {},
      }));
      let live = false, running = false, dirty = false, initial = true;
      let fallback: number | undefined, debounce: number | undefined;
      function arm(delay: number) {
        if (signal.aborted || live || fallback !== undefined) return;
        fallback = window.setTimeout(() => {
          fallback = undefined;
          void load();
        }, delay);
      }
      async function load() {
        if (signal.aborted) return;
        if (running) { dirty = true; return; }
        running = true;
        try {
          await refresh(signal, !initial);
          initial = false;
        } finally {
          running = false;
          if (dirty) { dirty = false; changed(); }
          else arm(30000);
        }
      }
      function changed() {
        if (signal.aborted || debounce !== undefined) return;
        debounce = window.setTimeout(() => {
          debounce = undefined;
          void load();
        }, 500);
      }
      function subscribe() {
        if (manager.getState() === "open") manager.send("subscribe");
      }
      const detach = manager.addListener({
        onOpen: subscribe,
        onStateChange(state) {
          if (state === "open") return;
          live = false;
          arm(initial ? 0 : 30000);
        },
        onMessage(text) {
          if (text === "ready" && !live) {
            live = true;
            clearTimeout(fallback);
            fallback = undefined;
            void load(); // resync after any gap, including a bfcache restore
          } else if (text === "changed" && live) changed();
        },
      });
      stop = () => {
        stop = undefined;
        detach();
        controller.abort();
        clearTimeout(fallback);
        clearTimeout(debounce);
        release(true);
      };
      arm(2500); // a slow or unsupported handshake must not block first paint
      subscribe();
    }
    const pause = () => stop?.();
    const hide = () => { suspended = true; pause(); };
    const show = () => { suspended = false; start(); };
    const visibility = () => document.hidden ? pause() : start();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    window.addEventListener("offline", pause);
    window.addEventListener("online", start);
    start();
    return () => {
      pause();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("offline", pause);
      window.removeEventListener("online", start);
    };
  }, [id, refresh]);
}
