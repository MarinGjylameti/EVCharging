import { AppState } from "react-native";
import { reportSessionExpired } from "./api";
import { apiBase } from "./config";

// Server-sent events are used only as invalidation signals, like the web app:
// every change triggers a fresh snapshot that the server authorizes again.
export type LiveChannel = "driver" | "operations" | "map";
export type LiveHint = { stationId?: string; eventType?: string; telemetryOnly?: boolean };
export type LiveEvent = { type: "changed"; hint: LiveHint | null } | { type: "resync" };
type Listener = (event: LiveEvent) => void;

const paths: Record<LiveChannel, string> = {
  driver: "/driver/stations/events", operations: "/admin/events", map: "/admin/map/events",
};
const staleAfter = 25_000, maxBackoff = 30_000;

export function createSseParser(dispatch: (event: string, data: string) => void) {
  let buffer = "", event = "", data: string[] = [];
  return (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r\n|\r|\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (data.length) dispatch(event || "message", data.join("\n"));
        event = ""; data = [];
      } else if (!line.startsWith(":")) {
        const split = line.indexOf(":");
        const field = split < 0 ? line : line.slice(0, split);
        const value = split < 0 ? "" : line.slice(split + 1).replace(/^ /, "");
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
      }
    }
  };
}

function parseHint(data: string): LiveHint | null {
  try {
    const value = JSON.parse(data);
    if (!value || typeof value !== "object") return null;
    return {
      stationId: typeof value.stationId === "string" ? value.stationId : undefined,
      eventType: typeof value.eventType === "string" ? value.eventType : undefined,
      telemetryOnly: value.telemetryOnly === true,
    };
  } catch { return null; }
}

class LiveConnection {
  listeners = new Set<Listener>();
  private xhr?: XMLHttpRequest;
  private retry?: ReturnType<typeof setTimeout>;
  private watchdog?: ReturnType<typeof setInterval>;
  private appState?: { remove: () => void };
  private backoff = 1500;
  private lastData = 0;
  private resync = false;
  private stopped = false;
  private denied = false;

  constructor(private channel: LiveChannel, private token: string, private onClose: () => void) {}

  start() {
    this.appState = AppState.addEventListener("change", state => {
      if (state === "active") { if (!this.xhr && !this.retry) this.connect(); }
      else { this.disconnect(); this.resync = false; }
    });
    this.watchdog = setInterval(() => {
      if (this.xhr && Date.now() - this.lastData > staleAfter) { this.disconnect(); this.lost(); }
    }, 5_000);
    if (AppState.currentState === "active") this.connect();
  }

  stop() {
    this.stopped = true;
    this.disconnect();
    if (this.watchdog) clearInterval(this.watchdog);
    this.appState?.remove();
  }

  private emit(event: LiveEvent) { for (const listener of [...this.listeners]) listener(event); }

  private disconnect() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = undefined;
    const xhr = this.xhr;
    this.xhr = undefined;
    if (xhr) { xhr.onreadystatechange = null; xhr.onprogress = null; xhr.onerror = null; xhr.onload = null; xhr.abort(); }
  }

  // Events may have been missed while the stream was closed, so the next
  // ready event asks subscribers for one fresh snapshot.
  private lost(delay = this.backoff) {
    if (this.stopped || this.denied || AppState.currentState !== "active") return;
    this.resync = true;
    this.retry = setTimeout(() => { this.retry = undefined; this.connect(); }, delay);
    this.backoff = Math.min(this.backoff * 2, maxBackoff);
  }

  private connect() {
    if (this.stopped || this.denied || this.xhr) return;
    const origin = apiBase(process.env.EXPO_PUBLIC_API_BASE_URL, typeof __DEV__ !== "undefined" && __DEV__);
    const xhr = new XMLHttpRequest();
    this.xhr = xhr;
    this.lastData = Date.now();
    let read = 0, accepted = false;
    const parse = createSseParser((event, data) => {
      if (this.xhr !== xhr) return;
      this.lastData = Date.now();
      if (event === "ready") {
        this.backoff = 1500;
        if (this.resync) { this.resync = false; this.emit({ type: "resync" }); }
      } else if (event === "changed") this.emit({ type: "changed", hint: parseHint(data) });
    });
    const consume = () => {
      if (this.xhr !== xhr || !accepted) return;
      const text = xhr.responseText ?? "";
      if (text.length > read) { parse(text.slice(read)); read = text.length; }
    };
    xhr.onreadystatechange = () => {
      if (this.xhr !== xhr || xhr.readyState < 2 || accepted) return;
      if (xhr.status === 401) { this.denied = true; this.disconnect(); void reportSessionExpired(this.token); return; }
      // A scoped denial only stops this stream; polling keeps the screen current.
      if (xhr.status === 403 || xhr.status === 404) { this.denied = true; this.disconnect(); return; }
      if (xhr.status !== 200 || !(xhr.getResponseHeader("content-type") ?? "").includes("text/event-stream")) {
        this.disconnect(); this.lost(); return;
      }
      accepted = true;
      consume();
    };
    xhr.onprogress = consume;
    xhr.onload = () => {
      if (this.xhr !== xhr) return;
      consume();
      this.xhr = undefined;
      // The server closes streams after 55 seconds; reconnect promptly.
      const healthy = accepted;
      if (healthy) this.backoff = 1500;
      this.lost(healthy ? 1500 : this.backoff);
    };
    xhr.onerror = () => { if (this.xhr === xhr) { this.xhr = undefined; this.lost(); } };
    xhr.open("GET", `${origin}/api/v1${paths[this.channel]}`);
    xhr.setRequestHeader("Accept", "text/event-stream");
    xhr.setRequestHeader("Cache-Control", "no-cache");
    xhr.setRequestHeader("Authorization", `Bearer ${this.token}`);
    xhr.send();
  }

  release(listener: Listener) {
    this.listeners.delete(listener);
    if (!this.listeners.size) { this.stop(); this.onClose(); }
  }
}

const connections = new Map<string, LiveConnection>();

/** Shares one stream per channel and session across every subscribed screen. */
export function subscribeLive(channel: LiveChannel, token: string, listener: Listener) {
  const key = `${channel}:${token}`;
  let connection = connections.get(key);
  if (!connection) {
    const created = new LiveConnection(channel, token, () => { if (connections.get(key) === created) connections.delete(key); });
    connections.set(key, created);
    connection = created;
    created.listeners.add(listener);
    created.start();
  } else connection.listeners.add(listener);
  const owner = connection;
  let active = true;
  return () => { if (active) { active = false; owner.release(listener); } };
}
