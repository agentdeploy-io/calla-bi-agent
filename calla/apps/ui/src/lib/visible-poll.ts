// For services that do not yet publish these changes. Never queue another
// tick until the previous request settles. pagehide also covers bfcache.
export function visiblePoll(task: (signal: AbortSignal) => Promise<unknown> | void,
                            delay: number, firstDelay = delay): () => void {
  let timer: number | undefined;
  let active: AbortController | undefined;
  let suspended = false;
  function pause() {
    clearTimeout(timer);
    timer = undefined;
    active?.abort();
    active = undefined;
  }
  function schedule(ms: number) {
    if (suspended || document.hidden || !navigator.onLine || active || timer !== undefined) return;
    timer = window.setTimeout(async () => {
      timer = undefined;
      const run = new AbortController();
      active = run;
      try { await task(run.signal); }
      finally {
        if (active === run) {
          active = undefined;
          schedule(delay);
        }
      }
    }, ms);
  }
  const hide = () => { suspended = true; pause(); };
  const show = () => { suspended = false; schedule(0); };
  const resume = () => schedule(0);
  const visibility = () => document.hidden ? pause() : resume();
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  window.addEventListener("offline", pause);
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", visibility);
  schedule(firstDelay);
  return () => {
    hide();
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
    window.removeEventListener("offline", pause);
    window.removeEventListener("online", resume);
    document.removeEventListener("visibilitychange", visibility);
  };
}
