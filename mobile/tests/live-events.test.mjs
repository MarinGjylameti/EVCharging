import test from "node:test";
import assert from "node:assert/strict";
import { compile } from "./helpers/compile.mjs";
const tick = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test("the SSE parser joins chunked frames, ignores comments and handles CRLF", () => {
  const { createSseParser } = compile("../../src/live-events.ts", { "react-native": {}, "./api": {}, "./config": {} });
  const seen = [];
  const parse = createSseParser((event, data) => seen.push([event, data]));
  parse("retry: 1500\nevent: ready\nda"); parse("ta: {}\n\n: keepalive\n\nevent: changed\r\ndata: {\"stationId\":\"a\"}\r\n\r\n");
  parse("data: one\ndata: two\n\n");
  assert.deepEqual(seen, [["ready", "{}"], ["changed", "{\"stationId\":\"a\"}"], ["message", "one\ntwo"]]);
});

function liveHarness(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const requests = [], expired = []; let appListener, state = "active";
  class FakeXhr {
    constructor() { this.readyState = 0; this.status = 0; this.responseText = ""; this.headers = {}; this.aborted = false; requests.push(this); }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader(name, value) { this.headers[name] = value; }
    send() {}
    abort() { this.aborted = true; }
    getResponseHeader(name) { return name === "content-type" ? this.contentType : null; }
    respond(status, contentType = "text/event-stream") { this.status = status; this.contentType = contentType; this.readyState = 2; this.onreadystatechange?.(); }
    push(text) { this.responseText += text; this.readyState = 3; this.onprogress?.(); }
    end() { this.readyState = 4; this.onload?.(); }
  }
  const previous = globalThis.XMLHttpRequest; globalThis.XMLHttpRequest = FakeXhr;
  t.after(() => { globalThis.XMLHttpRequest = previous; });
  const live = compile("../../src/live-events.ts", {
    "react-native": { AppState: { get currentState() { return state; }, addEventListener: (_, fn) => { appListener = fn; return { remove() { appListener = undefined; } }; } } },
    "./api": { reportSessionExpired: async token => { expired.push(token); } },
    "./config": { apiBase: () => "https://api.test" },
  });
  return { live, requests, expired, setState: next => { state = next; appListener?.(next); }, hasAppListener: () => !!appListener };
}

test("one authenticated stream is shared, reconnects after the server cap and resyncs once", async t => {
  const { live, requests, hasAppListener } = liveHarness(t);
  const a = [], b = [];
  const stopA = live.subscribeLive("operations", "tok", event => a.push(event));
  const stopB = live.subscribeLive("operations", "tok", event => b.push(event));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://api.test/api/v1/admin/events");
  assert.equal(requests[0].headers.Authorization, "Bearer tok");
  requests[0].respond(200); requests[0].push("event: ready\ndata: {}\n\n");
  assert.deepEqual(a, []);
  requests[0].push("event: changed\ndata: {\"stationId\":\"S1\",\"eventType\":\"SessionMeasured\",\"telemetryOnly\":false}\n\n");
  assert.deepEqual(a, [{ type: "changed", hint: { stationId: "S1", eventType: "SessionMeasured", telemetryOnly: false } }]);
  assert.deepEqual(b, a);
  requests[0].end();
  t.mock.timers.tick(1500); assert.equal(requests.length, 2);
  requests[1].respond(200); requests[1].push("event: ready\ndata: {}\n\n");
  assert.deepEqual(a.at(-1), { type: "resync" });
  stopA(); assert.equal(requests[1].aborted, false);
  stopB(); assert.equal(requests[1].aborted, true); assert.equal(hasAppListener(), false);
  t.mock.timers.tick(60000); assert.equal(requests.length, 2);
});

test("401 expires only that session, 403 stops the stream without retrying, background closes it", async t => {
  const { live, requests, expired, setState } = liveHarness(t);
  const stop = live.subscribeLive("driver", "old", () => {});
  requests[0].respond(401); assert.deepEqual(expired, ["old"]);
  t.mock.timers.tick(60000); assert.equal(requests.length, 1); stop();
  const stopMap = live.subscribeLive("map", "tok", () => {});
  requests[1].respond(403); t.mock.timers.tick(60000); assert.equal(requests.length, 2); stopMap();
  const stopDriver = live.subscribeLive("driver", "tok", () => {});
  requests[2].respond(200); setState("background"); assert.equal(requests[2].aborted, true);
  t.mock.timers.tick(60000); assert.equal(requests.length, 3);
  setState("active"); assert.equal(requests.length, 4); stopDriver();
});

test("HTML loading pages and silent streams reconnect with backoff", async t => {
  const { live, requests } = liveHarness(t);
  const stop = live.subscribeLive("driver", "tok", () => {});
  requests[0].respond(200, "text/html"); t.mock.timers.tick(1499); assert.equal(requests.length, 1);
  t.mock.timers.tick(1); assert.equal(requests.length, 2);
  requests[1].respond(200); requests[1].push("event: ready\ndata: {}\n\n");
  t.mock.timers.tick(30000); assert.equal(requests[1].aborted, true); assert.ok(requests.length >= 2);
  t.mock.timers.tick(3000); assert.equal(requests.length, 3); stop();
});

test("live changes refresh once after a burst, filtered hints are ignored and in-flight reads get one trailing refresh", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let effect, emit, resolve, calls = 0, unsubscribed = false;
  const { useForegroundPoll } = compile("../../src/use-foreground-poll.ts", {
    react: { useRef: value => ({ current: value }), useEffect: run => { effect ??= run; } },
    "react-native": { AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) } },
    "./live-events": { subscribeLive: (channel, token, fn) => { assert.deepEqual([channel, token], ["driver", "tok"]); emit = fn; return () => { unsubscribed = true; }; } },
  });
  useForegroundPoll(() => { calls++; return new Promise(done => { resolve = done; }); }, 30000, true, "a",
    { channel: "driver", token: "tok", accept: hint => hint?.stationId !== "other" });
  const cleanup = effect(); assert.equal(calls, 1);
  resolve(); await tick();
  emit({ type: "changed", hint: { stationId: "other" } }); t.mock.timers.tick(250); await tick(); assert.equal(calls, 1);
  emit({ type: "changed", hint: { stationId: "mine" } }); emit({ type: "changed", hint: null }); emit({ type: "resync" });
  t.mock.timers.tick(250); await tick(); assert.equal(calls, 2);
  emit({ type: "changed", hint: null }); t.mock.timers.tick(250); await tick(); assert.equal(calls, 2);
  resolve(); await tick(); assert.equal(calls, 3);
  resolve(); await tick(); t.mock.timers.tick(29999); await tick(); assert.equal(calls, 3);
  cleanup(); assert.equal(unsubscribed, true);
});

test("operations resources choose the scoped stream and only metering screens accept measurements", () => {
  const { liveSource } = compile("../../src/operations.ts", { react: {}, "./api": {}, "./i18n": {}, "./use-foreground-poll": {} });
  assert.equal(liveSource("t", "/features"), undefined);
  assert.equal(liveSource("t", "/admin/logs?beforeId="), undefined);
  assert.equal(liveSource("t", "/admin/map/stations").channel, "map");
  const stations = liveSource("t", "/admin/stations"), sessions = liveSource("t", "/admin/sessions?page=1");
  assert.equal(stations.channel, "operations");
  assert.equal(stations.accept({ eventType: "SessionMeasured" }), false);
  assert.equal(stations.accept({ eventType: "StationUpdated", telemetryOnly: true }), false);
  assert.equal(stations.accept({ eventType: "DeviceCommandChanged" }), false);
  assert.equal(stations.accept(null), true);
  assert.equal(sessions.accept({ eventType: "SessionMeasured" }), true);
  const charging = liveSource("t", "/admin/stations/AB-12/charging?connector=1");
  assert.equal(charging.accept({ stationId: "ab-12", eventType: "SessionMeasured" }), true);
  assert.equal(charging.accept({ stationId: "cd-34", eventType: "SessionMeasured" }), false);
  assert.equal(liveSource("t", "/admin/stations/ab-12/device").accept({ stationId: "ab-12", eventType: "SessionMeasured" }), false);
});
