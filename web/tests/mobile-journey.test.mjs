import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTypescript } from "./helpers/load-typescript.mjs";
import { stationConnectors } from "./helpers/station-connectors.mjs";
import * as availability from "../../shared/availability.ts";

function hooks() {
  const values = []; let index = 0;
  const state = { effects: [], reset() { index = 0; state.effects = []; }, react: {
    ...React,
    useState(initial) { const i = index++; if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial; return [values[i], next => { values[i] = typeof next === "function" ? next(values[i]) : next; }]; },
    useRef(initial) { const i = index++; values[i] ??= { current: initial }; return values[i]; },
    useEffect(effect) { state.effects.push(effect); },
  } }; return state;
}
function nodes(tree, predicate) { return !tree || typeof tree !== "object" ? [] : [...(predicate(tree) ? [tree] : []), ...[tree.props?.children].flat(Infinity).flatMap(child => nodes(child, predicate))]; }
const station = { id: "station-a", name: "Station A", code: "CP-001", city: "Tirana", address: "Address", latitude: 41, longitude: 19, powerKW: 22, pricePerKWh: .35, connectorCount: 1, connectorType: "CCS2", status: "Available", version: 1, isArchived: false };

test("phone station selection opens the editor, protects unsaved changes and returns to the list", t => {
  const oldWindow = globalThis.window, oldFrame = globalThis.requestAnimationFrame;
  let discard = false, confirmations = 0;
  globalThis.window = { confirm: () => { confirmations++; return discard; } };
  globalThis.requestAnimationFrame = () => 0;
  t.after(() => { globalThis.window = oldWindow; globalThis.requestAnimationFrame = oldFrame; });
  const state = hooks();
  const { StationManager } = loadTypescript(new URL("../src/features/stations/station-manager.tsx", import.meta.url), {
    react: state.react, "../operations/device-manager": { DeviceManager: () => null },
    "./station-connectors": stationConnectors, "@/lib/availability": availability,
    "../operations/use-operations-live": { useOperationsLive: () => true }, "../operations/api": {},
  });
  const render = () => { state.reset(); return StationManager({ initial: [station], language: "en", canEdit: true }); };
  const grid = tree => nodes(tree, n => n.props["data-editor-open"] !== undefined)[0];
  let tree = render(); assert.equal(grid(tree).props["data-editor-open"], false);
  nodes(tree, n => n.props.className === "station-admin-row")[0].props.onClick();
  tree = render(); assert.equal(grid(tree).props["data-editor-open"], true);
  nodes(tree, n => n.type === "input" && n.props.value === "Station A")[0].props.onChange({ target: { value: "Edited name" } });
  tree = render(); nodes(tree, n => n.props.className === "button-outline station-mobile-back")[0].props.onClick();
  tree = render(); assert.equal(grid(tree).props["data-editor-open"], true); assert.equal(confirmations, 1);
  assert.ok(nodes(tree, n => n.type === "input" && n.props.value === "Edited name").length);
  discard = true; nodes(tree, n => n.props.className === "button-outline station-mobile-back")[0].props.onClick();
  tree = render(); assert.equal(grid(tree).props["data-editor-open"], false);
  assert.ok(nodes(tree, n => n.type === "input" && n.props.value === "Station A").length);
});

test("archived stations can be restored or deleted and the form takes its address from the location", async t => {
  const oldWindow = globalThis.window, oldFrame = globalThis.requestAnimationFrame, oldFetch = globalThis.fetch;
  globalThis.window = { confirm: () => true, matchMedia: () => ({ matches: false }) };
  globalThis.requestAnimationFrame = () => 0;
  const sent = [];
  globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); sent.push(body); return Response.json({ ...archived, version: 6, isArchived: body.operation !== "restore" }); };
  t.after(() => { globalThis.window = oldWindow; globalThis.requestAnimationFrame = oldFrame; globalThis.fetch = oldFetch; });
  const location = { id: "location-a", name: "Xhuxhat", city: "Tirana", address: "Rruga e Kavajës 7", latitude: 41.3, longitude: 19.8, isArchived: false, version: 1 };
  const archived = { ...station, locationId: location.id, isArchived: true, version: 5 };
  const mount = () => {
    const state = hooks();
    const { StationManager } = loadTypescript(new URL("../src/features/stations/station-manager.tsx", import.meta.url), {
      react: state.react, "../operations/device-manager": { DeviceManager: () => null },
      "./station-connectors": stationConnectors, "@/lib/availability": availability,
      "../operations/use-operations-live": { useOperationsLive: () => true }, "../operations/api": {},
    });
    const render = () => { state.reset(); return StationManager({ initial: [archived], locations: [location], language: "en", canEdit: true, superadmin: true }); };
    nodes(render(), n => n.props.className === "station-admin-row")[0].props.onClick();
    return render;
  };
  const button = (tree, text) => nodes(tree, n => n.type === "button" && [n.props.children].flat().includes(text))[0];
  let render = mount(); const html = renderToStaticMarkup(render());
  assert.match(html, /Restore station/); assert.match(html, /Delete station/); assert.doesNotMatch(html, /Archive station/);
  assert.match(html, /Rruga e Kavajës 7 · Tirana/); assert.match(html, /New location/);
  assert.doesNotMatch(html, />City</); assert.doesNotMatch(html, />Latitude</);
  button(render(), "Restore station").props.onClick(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent[0], { operation: "restore", id: archived.id, version: 5 });
  assert.match(renderToStaticMarkup(render()), /Archive station/);
  render = mount(); button(render(), "Delete station").props.onClick(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent[1], { operation: "delete", id: archived.id, version: 5 });
  assert.match(renderToStaticMarkup(render()), /No stations found/);
});

test("operator station data refreshes both connector rows and the available count without a page reload", async () => {
  const state = hooks();
  let refresh;
  const point = { ...station, connectorCount: 2, connectors: [{ number: 1, status: "Available" }, { number: 2, status: "Available" }] };
  const updated = { ...point, version: 2, connectors: [point.connectors[0], { number: 2, status: "Charging" }] };
  const { StationManager } = loadTypescript(new URL("../src/features/stations/station-manager.tsx", import.meta.url), {
    react: state.react, "../operations/device-manager": { DeviceManager: () => null },
    "./station-connectors": stationConnectors, "@/lib/availability": availability,
    "../operations/use-operations-live": { useOperationsLive: fn => { refresh = fn; return true; } },
    "../operations/api": { operations: async resource => resource === "stations" ? [updated] : [] },
  });
  const render = () => {
    state.reset();
    return renderToStaticMarkup(StationManager({ initial: [point], language: "en", canEdit: true }));
  };
  assert.match(render(), /2\/2 available/);
  await refresh(new AbortController().signal);
  const html = render();
  assert.match(html, /1\/2 available/);
  assert.match(html, /Connector 1<\/strong><span><i[^>]*><\/i>Available/);
  assert.match(html, /Connector 2<\/strong><span><i[^>]*><\/i>Charging/);
  assert.doesNotMatch(html, /href="\/driver\//);
});

test("session filters reject invalid dates and late responses cannot replace a newer result", async () => {
  const state = hooks(), pending = []; let refresh;
  const { SessionsMonitor, sessionQuery } = loadTypescript(new URL("../src/features/operations/sessions-monitor.tsx", import.meta.url), {
    react: state.react, "./use-operations-live": { useOperationsLive: fn => { refresh = fn; return true; } },
    "./api": { operations: (...args) => new Promise(resolve => pending.push({ args, resolve })), failure: () => "Read failed" },
  });
  const filter = { stationId: "", locationId: "", status: "", from: "2026-10-18T12:00", until: "2026-10-18T11:00", driver: "", page: 1 };
  assert.throws(() => sessionQuery(filter), /invalid_session_dates/);
  assert.throws(() => sessionQuery({ ...filter, from: "invalid", until: "" }), /invalid_session_dates/);
  const initial = { items: [], total: 0, page: 1, pageSize: 20 };
  const render = () => { state.reset(); return SessionsMonitor({ initial, stations: [], locations: [], language: "en" }); };
  let tree = render(); const oldRead = refresh(new AbortController().signal);
  nodes(tree, n => n.type === "input" && n.props.placeholder === "Search for a driver")[0].props.onChange({ target: { value: "New driver" } });
  tree = render(); nodes(tree, n => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
  render(); const newRead = refresh(new AbortController().signal);
  assert.match(pending[1].args[2], /driver=New\+driver/);
  pending[1].resolve({ ...initial, total: 3 }); await newRead;
  pending[0].resolve({ ...initial, total: 999 }); await oldRead;
  const html = renderToStaticMarkup(render());
  assert.match(html, /3 sessions/); assert.doesNotMatch(html, /999 sessions/);
});

test("the operator session monitor displays connector 2 measurements before the transaction ends", async () => {
  const state = hooks();
  let refresh;
  const session = { id: "charge-2", stationCode: station.code, stationName: station.name, connectorNumber: 2, status: "Charging",
    startedAt: "2026-12-19T18:51:32Z", endedAt: null, energyKWh: 0, energyObservedAt: null, powerKW: null, stateOfCharge: null, currency: "EUR", unitPriceSnapshot: .35 };
  const initial = { items: [session], total: 1, page: 1, pageSize: 20 };
  const { SessionsMonitor } = loadTypescript(new URL("../src/features/operations/sessions-monitor.tsx", import.meta.url), {
    react: state.react, "./use-operations-live": { useOperationsLive: (fn, measurements) => { assert.equal(measurements, true); refresh = fn; return true; } },
    "./api": { operations: async () => ({ ...initial, items: [{ ...session, energyKWh: 21.09, energyObservedAt: "2026-12-19T19:29:05Z", powerKW: 35.1, stateOfCharge: 37 }] }) },
  });
  const render = () => { state.reset(); return renderToStaticMarkup(SessionsMonitor({ initial, stations: [station], locations: [], language: "en" })); };
  assert.match(render(), /Waiting for energy reading/);
  await refresh(new AbortController().signal);
  const html = render();
  assert.match(html, /Connector 2/);
  assert.match(html, /data-status="Charging"/);
  assert.match(html, /21\.090/);
  assert.match(html, /Last reading/);
  assert.doesNotMatch(html, /Waiting for energy reading/);
  assert.match(html, /35\.1/);
  assert.match(html, /37%/);
});
