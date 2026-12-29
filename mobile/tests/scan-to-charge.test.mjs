import assert from "node:assert/strict";
import test from "node:test";
import { compile, hooks, jsx, nodes } from "./helpers/compile.mjs";

const qr = compile("../../../shared/charging-qr.ts");
const station = { id: "14eedf70-4774-4b4d-808e-8f91dbbc13ce", connectorCount: 2 };
const valid = `greencharge:${station.id}:2`;
const deviceIdentity = "NKR2023072805";

function harness(scan, request = async () => ({ stationId: station.id }), point = station, platform = "android") {
  const state = hooks(), calls = [], opened = [];
  let cleanup;
  const { ScanToCharge } = compile("../../src/ScanToCharge.tsx", {
    react: { ...state.react, useEffect(fn) { cleanup = fn(); } }, "react/jsx-runtime": jsx,
    "react-native": { Platform: { OS: platform }, View: "View" },
    expo: { requireOptionalNativeModule: () => ({ scan }) },
    "../../shared/charging-qr": qr, "./ui": { Button: "Button", Notice: "Notice" },
    "./config": compile("../../src/config.ts"),
    "./i18n": compile("../../src/i18n.ts"),
    "./api": { request(...args) { calls.push(args); return request(...args); } },
  });
  function render() {
    state.reset();
    return ScanToCharge({ token: "account", language: "en", stations: [point], onOpenStation: (...args) => opened.push(args) });
  }
  const start = nodes(render(), n => n.type === "Button")[0].props.onPress;
  return { start, calls, opened, cleanup, error: () => nodes(render(), n => n.type === "Notice")[0]?.props.text };
}

test("a legacy label opens the correct station and connector without sending any request", async () => {
  const app = harness(async () => valid);
  await Promise.all([app.start(), app.start()]);
  assert.deepEqual(app.calls, []);
  assert.deepEqual(app.opened, [[station.id, 2]]);
});

test("new labels include the exact case-sensitive charger identity and use the server-resolved station", async () => {
  const value = qr.chargingLabel(deviceIdentity, 2);
  assert.equal(value, `greencharge:${deviceIdentity}:2`);
  const app = harness(async () => value);
  await Promise.all([app.start(), app.start()]);
  assert.deepEqual(app.calls.map(args => args.slice(0, 3)), [[`/driver/charge-points/${deviceIdentity}/connectors/2`, "account", "GET"]]);
  assert.deepEqual(app.opened, [[station.id, 2, deviceIdentity]]);
  assert.deepEqual(qr.readChargingLabel("greencharge:Case_Sensitive-123:1"), { kind: "device", identity: "Case_Sensitive-123", connector: 1 });
  assert.deepEqual(qr.readChargingLabel(qr.chargingLabel(station.id, 2)), { kind: "device", identity: station.id, connector: 2 });
  assert.deepEqual(qr.readChargingLabel(valid), { kind: "station", stationId: station.id, connector: 2 });
});

test("unknown device labels cannot open an unrelated station", async () => {
  const app = harness(async () => qr.chargingLabel("UNKNOWN", 1), async () => { throw new Error("invalid_connector"); });
  await app.start();
  assert.equal(app.calls.length, 1);
  assert.deepEqual(app.opened, []);
  assert.ok(app.error());
});

test("cancelled scans, arbitrary links, extra identity, invalid and demo connectors cannot send commands", async () => {
  for (const value of [null, "https://example.org/charge", valid + "?driver=123", valid + ":CARD", valid.slice(0, -1) + "0", valid.slice(0, -1) + "3", valid.replace("14ee", "24ee"), "greencharge:CP/other:1", "greencharge:CP-1:1\n"]) {
    const app = harness(async () => value);
    await app.start();
    assert.equal(app.calls.length, 0);
    assert.equal(app.opened.length, 0);
  }
  const demo = harness(async () => valid, undefined, { ...station, isDemo: true });
  await demo.start();
  assert.equal(demo.calls.length, 0);
});

test("a scan finishing after sign-out cannot open a station", async () => {
  const app = harness(async () => valid);
  const pending = app.start();
  app.cleanup();
  await pending;
  assert.equal(app.calls.length, 0);
  assert.equal(app.opened.length, 0);
});

test("a cancelled lookup cannot navigate when the reply arrives", async () => {
  let reply;
  const app = harness(async () => qr.chargingLabel(deviceIdentity, 2), () => new Promise(resolve => { reply = resolve; }));
  const pending = app.start();
  await new Promise(resolve => setImmediate(resolve));
  const signal = app.calls[0][4];
  app.cleanup();
  assert.equal(signal.aborted, true);
  reply({ stationId: station.id });
  await pending;
  assert.deepEqual(app.opened, []);
});

test("a lookup failure reports a connection error and leaves the scanner available", async () => {
  const app = harness(async () => qr.chargingLabel(deviceIdentity, 2), async () => { throw new Error("service_unavailable"); });
  await app.start();
  assert.equal(app.calls.length, 1);
  assert.deepEqual(app.opened, []);
  assert.match(app.error(), /Could not connect/);
});

test("iOS QR cancellation and camera denial never open a station", async () => {
  const cancel = harness(async () => null, undefined, station, "ios");
  await cancel.start();
  assert.deepEqual(cancel.opened, []);
  const denied = harness(async () => { throw Error("unavailable"); }, undefined, station, "ios");
  await denied.start();
  assert.match(denied.error(), /camera access/);
  assert.deepEqual(denied.calls, []);
  const success = harness(async () => valid, undefined, station, "ios");
  await success.start();
  assert.deepEqual(success.opened, [[station.id,2]]);
});
