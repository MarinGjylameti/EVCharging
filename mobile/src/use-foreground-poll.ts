import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { subscribeLive, type LiveChannel, type LiveHint } from "./live-events";

export type LiveSource = { channel: LiveChannel; token: string; accept?: (hint: LiveHint | null) => boolean; debounce?: number };

export function useForegroundPoll(refresh: (signal: AbortSignal) => Promise<void>, interval: number, enabled = true, identity = "", live?: LiveSource) {
  const latest = useRef(refresh);
  latest.current = refresh;
  const accept = useRef(live?.accept);
  accept.current = live?.accept;
  // The interval is read when the next poll is scheduled, so changing it never restarts the loop or repeats a request.
  const delay = useRef(interval), reschedule = useRef<(() => void) | undefined>(undefined);
  delay.current = interval;
  const liveKey = live?.token ? `${live.channel}:${live.token}:${live.debounce ?? 250}` : "";
  useEffect(() => {
    if (!enabled) return;
    let active = AppState.currentState === "active", stopped = false, pending = false, running = false;
    let timer: ReturnType<typeof setTimeout> | undefined, liveTimer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    function schedule() { timer = setTimeout(() => { timer = undefined; void poll(); }, delay.current); }
    async function poll() {
      if (!active || stopped) return;
      // A change during a request gets one trailing refresh instead of a parallel one.
      if (running) { pending = true; return; }
      if (timer) clearTimeout(timer);
      timer = undefined;
      const current = new AbortController(); controller = current; running = true;
      try { await latest.current(current.signal); } catch { /* The screen reports its own connection error. */ }
      finally {
        if (controller === current) {
          running = false;
          if (!stopped && active) { if (pending) { pending = false; void poll(); } else schedule(); }
        }
      }
    }
    function cancel() {
      if (timer) clearTimeout(timer);
      if (liveTimer) clearTimeout(liveTimer);
      timer = liveTimer = undefined; pending = running = false;
      controller?.abort(); controller = undefined;
    }
    reschedule.current = () => { if (timer) { clearTimeout(timer); schedule(); } };
    if (active) void poll();
    const listener = AppState.addEventListener("change", state => {
      const next = state === "active";
      if (next === active) return;
      active = next; cancel(); if (active) void poll();
    });
    const unsubscribe = live?.token ? subscribeLive(live.channel, live.token, event => {
      if (stopped || !active || event.type === "changed" && accept.current && !accept.current(event.hint)) return;
      if (!liveTimer) liveTimer = setTimeout(() => { liveTimer = undefined; void poll(); }, live.debounce ?? 250);
    }) : undefined;
    return () => { stopped = true; cancel(); reschedule.current = undefined; listener.remove(); unsubscribe?.(); };
  }, [enabled, identity, liveKey]);
  // A pending wait is restarted with the new interval; no request is made.
  useEffect(() => { reschedule.current?.(); }, [interval]);
}
