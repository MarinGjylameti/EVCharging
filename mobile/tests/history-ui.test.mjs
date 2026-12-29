import test from "node:test";
import assert from "node:assert/strict";
import { compile, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";
import { historyPageFixture } from "../../tests/helpers/history-page.mjs";

const ui = mockUI(Object.fromEntries(["Button", "Card", "ChoiceField", "Notice", "Screen"].map(name => [name, name])));
const historyData = compile("../../../shared/history.ts");
const native = { Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", View: "View", StyleSheet: { create: styles => styles } };
const charge = (id, extra = {}) => ({ id, stationId: "A", stationName: `Station ${id}`, startedAt: "2026-10-07T11:00:00Z", endedAt: "2026-10-07T12:05:00Z", energyKWh: 12, totalCost: 4, currency: "EUR", unitPriceSnapshot: .35, ...extra });

function mountHistory(history, { result } = {}) {
  const state = hooks(), queries = [];
  const screen = compile("../../src/HistoryScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": native, "../../shared/history": historyData, "./i18n": compile("../../src/i18n.ts"), "./ui": ui,
    "./DateField": { DateField: "DateField" }, "../../shared/history-query": compile("../../../shared/history-query.ts"),
    "./use-history-page": { useHistoryPage: (_token, filters, page, bucket) => { queries.push({ filters, page, bucket }); return result ?? { data: historyPageFixture(history, historyData, filters, page, bucket), reload: async () => {} }; } },
  });
  const render = () => { state.reset(); return screen.HistoryScreen({ token: "driver-token", language: "en" }); };
  return { render, queries, sessionMinutes: screen.sessionMinutes };
}
const tab = (tree, label) => nodes(tree, item => item.props?.accessibilityRole === "tab" && item.props.accessibilityLabel === label)[0];
const row = (tree, station) => nodes(tree, item => item.type === "Pressable" && item.props.accessibilityState?.expanded !== undefined && item.props.accessibilityLabel?.startsWith(station))[0];

test("session duration is derived only from valid, ordered start and end times", () => {
  const { sessionMinutes } = mountHistory([]);
  assert.equal(sessionMinutes("2026-10-07T11:00:00Z", "2026-10-07T12:05:00Z"), 65);
  assert.equal(sessionMinutes("2026-10-07T12:05:00Z", "2026-10-07T11:00:00Z"), null);
  assert.equal(sessionMinutes("2026-10-07T11:00:00Z", "2026-10-07T11:00:00Z"), null);
  assert.equal(sessionMinutes("", "2026-10-07T11:00:00Z"), null);
});

test("expanded sessions show real details and omit duration when the timestamps are unreliable", () => {
  const history = mountHistory([charge("valid"), charge("reversed", { startedAt: "2026-10-07T13:00:00Z" }), charge("broken", { startedAt: "not-a-date" })]);
  const expand = station => { row(history.render(), station).props.onPress(); return JSON.stringify(nodes(history.render(), item => item.type === "View" && JSON.stringify(item).includes("Price per kWh") && JSON.stringify(item).includes("informational")).at(-1)); };
  const valid = expand("Station valid");
  assert.match(valid, /Duration/); assert.match(valid, /1 h 05 min/); assert.match(valid, /0\.35 EUR/);
  assert.equal(row(history.render(), "Station valid").props.accessibilityState.expanded, true);
  assert.doesNotMatch(expand("Station reversed"), /Duration/);
  assert.doesNotMatch(expand("Station broken"), /Duration/);
});

test("the period selector, custom dates and filters drive the history query", () => {
  const history = mountHistory([charge("1"), charge("2", { stationId: "B", stationName: "Station B", energyKWh: 40 })]);
  assert.equal(tab(history.render(), "7 days").props.accessibilityState.selected, true);
  tab(history.render(), "30 days").props.onPress();
  assert.equal(tab(history.render(), "30 days").props.accessibilityState.selected, true); assert.equal(history.queries.at(-1).filters.period, "30d");
  tab(history.render(), "Dates").props.onPress();
  const dates = nodes(history.render(), item => item.type === "DateField");
  assert.deepEqual(dates.map(item => item.props.label), ["From date", "Until date"]);
  dates[1].props.onChange("2026-01-01");
  assert.ok(nodes(history.render(), item => item.type === "Notice").some(item => item.props.text === "Enter valid dates with the end on or after the start."));
  tab(history.render(), "7 days").props.onPress();
  nodes(history.render(), item => item.props?.accessibilityLabel === "History filters")[0].props.onPress();
  nodes(history.render(), item => item.type === "ChoiceField" && item.props.label === "Energy per session")[0].props.onChange("large");
  history.render(); assert.equal(history.queries.at(-1).filters.energy, "large"); assert.equal(history.queries.at(-1).page, 1);
  assert.match(JSON.stringify(history.render()), /1 applied/);
  assert.ok(row(history.render(), "Station B")); assert.equal(row(history.render(), "Station 1"), undefined);
});

test("summary keeps currencies separate and the chart bars remain accessible drill-downs", () => {
  const history = mountHistory([charge("1"), charge("2", { currency: "ALL", totalCost: 400 })]);
  const tree = history.render();
  const summary = JSON.stringify(nodes(tree, item => item.props?.accessibilityRole === "summary")[0]);
  assert.match(summary, /"EUR"/); assert.match(summary, /"ALL"/); assert.match(summary, /24/);
  const bar = nodes(tree, item => item.type === "Pressable" && /: 24 kWh, 2 Charges$/.test(item.props.accessibilityLabel ?? ""))[0];
  bar.props.onPress();
  const selected = history.render(); assert.equal(history.queries.at(-1).bucket, bar.key);
  assert.ok(nodes(selected, item => item.type === "Button" && item.props.title === "Show the whole period")[0]);
});

test("stale data stays visible with a retry while an empty account shows the empty state", async () => {
  let reloads = 0;
  const data = historyPageFixture([charge("1")], historyData);
  const stale = mountHistory([], { result: { data, error: "service_unavailable", pending: false, reload: async () => { reloads++; } } }).render();
  assert.match(JSON.stringify(stale), /Showing the last loaded data/); assert.ok(nodes(stale, item => item.props?.accessibilityLabel?.startsWith("Station 1")).length);
  nodes(stale, item => item.type === "Button" && item.props.title === "Try again")[0].props.onPress(); await Promise.resolve();
  assert.equal(reloads, 1);
  const empty = mountHistory([], { result: { data: historyPageFixture([], historyData), error: "", pending: false, reload: async () => {} } }).render();
  assert.match(JSON.stringify(empty), /No charging history yet/);
});
