import { useEffect, useRef } from "react";
import { AppState } from "react-native";

export function useForegroundPoll(refresh: (signal: AbortSignal) => Promise<void>, interval: number, enabled = true, identity = "") {
  const latest = useRef(refresh);
  latest.current = refresh;
  // The interval is read when the next poll is scheduled, so changing it never restarts the loop or repeats a request.
  const delay = useRef(interval), reschedule = useRef<(() => void) | undefined>(undefined);
  delay.current = interval;
  useEffect(() => {
    if (!enabled) return;
    let active = AppState.currentState === "active", stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    function schedule() { timer = setTimeout(() => { timer = undefined; void poll(); }, delay.current); }
    async function poll() {
      if (!active || stopped) return;
      const current = new AbortController(); controller = current;
      try { await latest.current(current.signal); } catch { /* The screen reports its own connection error. */ }
      finally { if (!stopped && active && controller === current) schedule(); }
    }
    function cancel() { if (timer) clearTimeout(timer); timer = undefined; controller?.abort(); controller = undefined; }
    reschedule.current = () => { if (timer) { clearTimeout(timer); schedule(); } };
    if (active) void poll();
    const listener = AppState.addEventListener("change", state => {
      const next = state === "active";
      if (next === active) return;
      active = next; cancel(); if (active) void poll();
    });
    return () => { stopped = true; cancel(); reschedule.current = undefined; listener.remove(); };
  }, [enabled, identity]);
  // A pending wait is restarted with the new interval; no request is made.
  useEffect(() => { reschedule.current?.(); }, [interval]);
}
