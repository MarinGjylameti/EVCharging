import test from "node:test";
import assert from "node:assert/strict";
import { compile, jsx, mockUI, nodes } from "./helpers/compile.mjs";

const { ActiveChargingShortcut } = compile("../../src/ActiveChargingShortcut.tsx", {
  "react/jsx-runtime": jsx,
  "react-native": { Text: "Text", View: "View", Pressable: "Pressable", StyleSheet: { create: value => value } },
  "./ui": mockUI(),
});
const session = { id: "session", stationId: "point", stationName: "Central", connectorId: 2, status: "Charging", stoppedAt: null };
const render = (sessions, options = {}) => ActiveChargingShortcut({ sessions, language: "sq", currentStationId: null, currentConnector: 1, stale: false, onOpen() {}, ...options });

test("return to charging uses the owned session and its exact connector", () => {
  const opened = [], tree = render([session], { onOpen: value => opened.push(value) });
  const button = nodes(tree, n => n.type === "Pressable")[0];
  assert.match(button.props.accessibilityLabel, /Shko te karikimi: Central, lidhësi 2/);
  button.props.onPress(); assert.deepEqual(opened, [session]);
});

test("shortcut hides on the exact active connector and disappears after confirmed completion", () => {
  assert.equal(render([]), null);
  assert.equal(render([session], { currentStationId: "point", currentConnector: 2 }), null);
  assert.ok(render([session], { currentStationId: "point", currentConnector: 1 }));
  assert.equal(render([{ ...session, stoppedAt: "2026-10-18T12:00:00Z" }]), null);
  const stale = render([{...session,energyKWh:42}], { stale:true });
  assert.match(JSON.stringify(stale), /Kontrollo seancën/);
  assert.doesNotMatch(JSON.stringify(stale), /42 kWh|Shko te karikimi/);
});

test("paused and disconnected sessions remain reachable without claiming they are charging", () => {
  for (const status of ["PausedByVehicle", "PausedByCharger", "ConnectionLost", "Faulted", "Finishing", "Connecting", "Unavailable"]) {
    assert.match(JSON.stringify(render([{ ...session, status }])), /Shiko seancën/);
  }
  assert.ok(render([{ ...session, status: "Charging" }]));
});
