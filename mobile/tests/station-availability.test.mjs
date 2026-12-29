import test from "node:test";
import assert from "node:assert/strict";
import { compile, compileStationData, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";

const availability = compile("../../../shared/availability.ts");
const native = { Text: "Text", View: "View", Pressable: "Pressable", StyleSheet: { create: value => value } };
const forecast = now => ({ connectorId: 2, observedAt: new Date(now).toISOString(), estimatedAvailableAt: new Date(now + 40 * 60000).toISOString(), validUntil: new Date(now + 120000).toISOString(), source: "Calculated" });

for (const platform of ["ios", "android"]) test(`${platform}: public station estimate appears only in details and expires without exposing another driver's session`, async t => {
  const original = Date.now; let now = Date.parse("2026-10-18T12:00:00Z"); Date.now = () => now; t.after(() => { Date.now = original; });
  const state = hooks(); let poll;
  const { StationAvailability } = compile("../../src/StationAvailability.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Platform: { OS: platform } },
    "./ui": mockUI(),
    "../../shared/availability": availability, "./use-foreground-poll": { useForegroundPoll: callback => { poll = callback; } },
  });
  const station = { status: "Charging", availabilityForecast: forecast(now) };
  const render = (value = station, stale = false) => { state.reset(); return StationAvailability({ station: value, language: "en", stale }); };
  let output = JSON.stringify(render());
  assert.match(output, /About 40 min remaining/); assert.match(output, /Connector/); assert.match(output, /battery is full/);
  assert.doesNotMatch(JSON.stringify(render(station, true)), /About .* min remaining/);
  now += 60000; await poll(); assert.match(JSON.stringify(render()), /About 39 min remaining/);
  now += 60000; await poll(); assert.doesNotMatch(JSON.stringify(render()), /About .* min remaining/);
  assert.match(JSON.stringify(render()), /fresh estimate/);
  assert.equal(render({ ...station, status: "Available" }), null);
  assert.match(JSON.stringify(render({ status: "Charging" })), /fresh estimate/);
  assert.match(JSON.stringify(render({ ...station, availabilityForecast: { ...forecast(now), source: "Simulator" } })), /simulation target/);
});

function summaryCard() {
  const data = compileStationData();
  const { StationSummaryCard } = compile("../../src/StationSummaryCard.tsx", {
    "react/jsx-runtime": jsx, "react-native": native, "./station-data": data, "./i18n": compile("../../src/i18n.ts"),
    "./StationAvailability": { StationAvailability: "StationAvailability" }, "./ui": mockUI({ Button: "Button" }),
  });
  return StationSummaryCard;
}

test("the selected station card exposes the public estimate; collapsed list cards stay compact", () => {
  const StationSummaryCard = summaryCard();
  const station = { status: "Charging", name: "Station", pricePerKWh: .35, currency: "EUR", availabilityForecast: forecast(Date.now()) };
  const props = { station, language: "sq", stale: false, onOpen() {}, onNavigate() {} };
  assert.equal(nodes(StationSummaryCard({ station: props.station, language: props.language, stale: props.stale }), n => n.type === "StationAvailability").length, 0);
  const detail = nodes(StationSummaryCard(props), n => n.type === "StationAvailability")[0];
  assert.equal(detail.props.station, station);
  assert.equal(detail.props.stale, false);
});

test("a two-connector card shows independent statuses and opens the exact number", () => {
  const StationSummaryCard = summaryCard(), opened = [];
  const station = { status: "Available", name: "Central", pricePerKWh: .35, connectorCount: 2,
    connectors: [{ number: 2, status: "Charging" }, { number: 1, status: "Available" }] };
  const props = { station, language: "sq", stale: false, onOpen: number => opened.push(number), onNavigate() {} };
  const tree = StationSummaryCard(props);
  const rows = nodes(tree, n => n.type === "Pressable");
  assert.equal(rows.length, 2);
  assert.match(JSON.stringify(tree), /1\/2 të lirë/);
  assert.match(JSON.stringify(rows[0]), /I lirë/);
  assert.match(JSON.stringify(rows[1]), /Në karikim/);
  rows[1].props.onPress();
  assert.deepEqual(opened, [2]);
  const single = StationSummaryCard({ ...props, station: { ...station, connectorCount: 1, connectors: null } });
  nodes(single, n => n.type === "Button" && n.props.title === "Hap karikimin")[0].props.onPress();
  assert.deepEqual(opened, [2, 1]);
});
