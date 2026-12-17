import { useEffect, useSyncExternalStore } from "react";
import type { AgentConnectionStatus } from "@/types/agent";

// Reuse observed health and socket state. The sidebar must not open another
// connection or infer an outage when there are no recent events.
const listeners = new Set<() => void>();
const sources = new Map<symbol, {id:string;status:AgentConnectionStatus}>();
let snapshot = new Map<string,AgentConnectionStatus>();
function publish() {
  snapshot = new Map();
  for (const {id,status} of sources.values()) snapshot.set(id,status);
  listeners.forEach(fn=>fn());
}
function subscribe(fn:()=>void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function usePresence() {
  return useSyncExternalStore(subscribe,()=>snapshot,()=>snapshot);
}
export function useReportPresence(id:string|undefined,status:AgentConnectionStatus) {
  useEffect(()=>{
    if (!id || status==="unknown") return;
    const token = Symbol();
    sources.set(token,{id,status});
    publish();
    return ()=>{sources.delete(token);publish();};
  },[id,status]);
}
