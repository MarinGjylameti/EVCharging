import assert from "node:assert/strict";
import test from "node:test";
import { compile, hooks, jsx, nodes } from "./helpers/compile.mjs";

const qr = compile("../../../shared/charging-qr.ts");
const station = { id: "14eedf70-4774-4b4d-808e-8f91dbbc13ce", connectorCount: 2 };
const valid = `greencharge:${station.id}:2`;
const deviceIdentity = "NKR2023072805";

function harness(scan, request = async () => ({ status: "Pending" }), point = station) {
  const state = hooks(), calls = [], opened = [];
  let cleanup;
  const { ScanToCharge } = compile("../../src/ScanToCharge.tsx", {
    react: { ...state.react, useEffect(fn) { cleanup = fn(); } }, "react/jsx-runtime": jsx,
    "react-native": { Platform: { OS: "android" }, View: "View" },
    expo: { requireOptionalNativeModule: () => ({ scan }) },
    "../../shared/charging-qr": qr, "./ui": { Button: "Button", Notice: "Notice" },
    "./i18n": compile("../../src/i18n.ts"),
    "./api": { request(...args) { calls.push(args); return request(...args); } },
  });
  function render() {
    state.reset();
    return ScanToCharge({ token: "account", language: "en", stations: [point], onPending: (...args) => opened.push(args) });
  }
  const start = nodes(render(), n => n.type === "Button")[0].props.onPress;
  return { start, calls, opened, cleanup, error: () => nodes(render(), n => n.type === "Notice")[0]?.props.text };
}

test("one deliberate scan starts the labelled connector once without submitting an account or card", async () => {
  const app = harness(async () => valid);
  await Promise.all([app.start(), app.start()]);
  assert.deepEqual(app.calls, [[`/driver/stations/${station.id}/connectors/2/start`, "account", "POST"]]);
  assert.deepEqual(app.opened, [[station.id, 2]]);
});

test("new labels include the exact case-sensitive charger identity and use the server-resolved station", async () => {
  const value = qr.chargingLabel(deviceIdentity, 2);
  assert.equal(value, `greencharge:${deviceIdentity}:2`);
  const app = harness(async () => value, async () => ({ status: "Pending", stationId: station.id }));
  await Promise.all([app.start(), app.start()]);
  assert.deepEqual(app.calls, [[`/driver/charge-points/${deviceIdentity}/connectors/2/start`, "account", "POST"]]);
  assert.deepEqual(app.opened, [[station.id, 2]]);
  assert.deepEqual(qr.readChargingLabel("greencharge:Case_Sensitive-123:1"), { kind: "device", identity: "Case_Sensitive-123", connector: 1 });
  assert.deepEqual(qr.readChargingLabel(qr.chargingLabel(station.id, 2)), { kind: "device", identity: station.id, connector: 2 });
  assert.deepEqual(qr.readChargingLabel(valid), { kind: "station", stationId: station.id, connector: 2 });
});

test("unknown device labels cannot open an unrelated station or retry a start", async () => {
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

test("a stale scan after sign-out cannot start a charge", async () => {
  const app = harness(async () => valid);
  const pending = app.start();
  app.cleanup();
  await pending;
  assert.equal(app.calls.length, 0);
});

test("missing card, rejection and an uncertain result explain next steps without resending", async () => {
  for (const [code, expected] of [["card_required", /administrator/], ["start_rejected", /rejected/], ["service_unavailable", /No confirmation/]]) {
    const app = harness(async () => valid, async () => { throw new Error(code); });
    await app.start();
    assert.equal(app.calls.length, 1);
    assert.deepEqual(app.opened, []);
    assert.match(app.error(), expected);
  }
});
