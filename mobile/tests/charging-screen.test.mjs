import test from "node:test";
import assert from "node:assert/strict";
import { compile, compileStationData, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";
const station = { id: "14eedf70-4774-4b4d-808e-8f91dbbc13ce", name: "Station", address: "Address", city: "Tirana", status: "Available", connectorType: "CCS2", connectorCount: 1, powerKW: 50, pricePerKWh: .75, currency: "EUR" };
function screen(read, options = {}) {
  const state = hooks(); let refresh, clock, pollInterval;
  const { StationChargingScreen } = compile("../../src/StationChargingScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": { ActivityIndicator: "ActivityIndicator", Pressable: "Pressable", Text: "Text", View: "View", StyleSheet: { create: styles => styles } },
    "./api": { request: read }, "./config": compile("../../src/config.ts"), "./i18n": compile("../../src/i18n.ts"),
    "./station-data": compileStationData(), "../../shared/charging-guidance": compile("../../../shared/charging-guidance.ts"),
    "./ChargingProgressCard": { ChargingProgressCard: "ChargingProgressCard" },
    "./ChargingDiagnostics": { ChargingDiagnostics: "ChargingDiagnostics" },
    "./Simulator": { Simulator: "Simulator" },
    "./SwipeToStop": { SwipeToStop: "SwipeToStop" },
    "./use-foreground-poll": { useForegroundPoll: (run, interval, enabled) => { if (interval === 1000) clock = enabled ? run : undefined; else { refresh = run; pollInterval = interval; } } },
    "./ui": mockUI({ Button: "Button", Card: "Card", Chip: "Chip", Notice: "Notice", Screen: "Screen" }),
  });
  return { render: () => { state.reset(); return StationChargingScreen({ stationId: station.id, token: "test", language: "en", onBack() {}, onOpenProfile() {}, ...options }); }, refresh: () => refresh(), tick: () => clock?.(), interval: () => pollInterval };
}

test("a failed initial station read stops the loading spinner and offers recovery", async () => {
  const app = screen(async () => { throw new Error("service_unavailable"); });
  assert.equal(nodes(app.render(), n => n.type === "ActivityIndicator").length, 1);
  await assert.rejects(app.refresh(), /service_unavailable/);
  const tree = app.render();
  assert.equal(nodes(tree, n => n.type === "ActivityIndicator").length, 0);
  assert.match(JSON.stringify(tree), /could not be loaded/);
  assert.ok(nodes(tree, n => n.type === "Button" && n.props.title === "Try again").length);
});

test("returning to a charge loads its actual connector and manual changes update the shortcut context", async () => {
  const calls = [], changed = [];
  const app = screen(async path => { calls.push(path); return { station: { ...station, connectorCount: 2 }, session: null }; }, { initialConnector: 2, onConnectorChange: value => changed.push(value) });
  app.render(); await app.refresh();
  assert.match(calls[0], /connector=2$/);
  const tree = app.render();
  assert.equal(nodes(tree, n => n.type === "Chip" && n.props.title === "Connector 2")[0].props.selected, true);
  nodes(tree, n => n.type === "Chip" && n.props.title === "Connector 1")[0].props.onPress();
  assert.deepEqual(changed, [1]); app.render(); await app.refresh();
  assert.match(calls.at(-1), /connector=1$/);
});

test("the map's connector detail starts once and waits for the charger without showing a session", async () => {
  let current = { station: { ...station, connectorCount: 2 }, connector: { number: 2, status: "Available" }, deviceConnected: true, canConnect: false, inUse: false, session: null };
  const requests = [];
  const app = screen(async (path, _token, method) => {
    if (method === "POST") {
      requests.push(path);
      current = { ...current, remoteStartPending: true };
      return { status: "Pending" };
    }
    return current;
  }, { initialConnector: 2 });
  const start = () => nodes(app.render(), n => n.type === "Button" && n.props.title === "Start charging")[0];
  app.render(); await app.refresh();
  const button = start();
  button.props.onPress(); button.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, [`/driver/stations/${station.id}/connectors/2/start`]);
  assert.equal(start(), undefined);
  assert.match(JSON.stringify(app.render()), /Waiting for the charger/);
  assert.equal(nodes(app.render(), n => n.type === "ChargingProgressCard").length, 0);
  current = { ...current, remoteStartPending: false, connector: { ...current.connector, deviceStatus: "Faulted" } };
  await app.refresh();
  assert.equal(start(), undefined);
  current = { ...current, connector: { ...current.connector, deviceStatus: "Available" } };
  await app.refresh();
  assert.ok(start());
});

test("a QR destination starts only on button press and constrains the command to the scanned charger", async () => {
  const calls = [];
  const app = screen(async (path, _token, method) => {
    calls.push([path, method]);
    return { station: { ...station, connectorCount: 2 }, connector: { number: 2, status: "Available" }, deviceConnected: true, session: null };
  }, { initialConnector: 2, expectedDeviceIdentity: "Case_Sensitive-123" });
  app.render();
  await app.refresh();
  assert.deepEqual(calls, [[`/driver/stations/${station.id}/charging?connector=2`, "GET"]]);
  nodes(app.render(), n => n.type === "Button" && n.props.title === "Start charging")[0].props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls.filter(([, method]) => method === "POST"), [
    [`/driver/stations/${station.id}/connectors/2/start?expectedDeviceIdentity=Case_Sensitive-123`, "POST"],
  ]);
});

test("stop waits for the charger to report completion and does not dispatch again while pending", async () => {
  const session = { id: "personal-session", status: "Charging", connectorId: 1, stoppedAt: null };
  const calls = [], ended = [];
  let snapshot = { station, session, deviceConnected: true, remoteStopAvailable: true };
  const app = screen(async (path, _token, method) => {
    if (method === "POST") { calls.push(path); return { status: "Pending" }; }
    return snapshot;
  }, { onSessionEnded: id => ended.push(id) });
  const progress = () => nodes(app.render(), n => n.type === "ChargingProgressCard")[0];
  const swipe = () => nodes(progress().props.controls, n => n.type === "SwipeToStop")[0];
  app.render(); await app.refresh();
  assert.deepEqual(calls, []);
  const action = swipe().props.onStop;
  action(); action();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["/driver/charging-sessions/personal-session/stop"]);
  assert.equal(swipe(), undefined);
  assert.equal(progress().props.session.stoppedAt, null);
  assert.deepEqual(ended, []);
  snapshot = { ...snapshot, session: { ...session, stoppedAt: "2026-10-18T11:05:00Z" }, remoteStopAvailable: false };
  await app.refresh();
  assert.equal(swipe(), undefined);
  assert.deepEqual(ended, [session.id]);
});

test("the stop slider ignores a tap, short drags and cancellation; a full swipe or explicit accessibility confirmation stops", () => {
  const state = hooks();
  let gesture, alert, stops = 0;
  const { SwipeToStop } = compile("../../src/SwipeToStop.tsx", {
    react: state.react, "react/jsx-runtime": jsx,
    "react-native": { StyleSheet: { create: styles => styles }, Text: "Text", View: "View",
      PanResponder: { create: handlers => { gesture = handlers; return { panHandlers: {} }; } },
      Animated: { View: "AnimatedView", Value: class { setValue() {} }, timing: () => ({ start() {} }) },
      Alert: { alert: (...args) => { alert = args; } },
    },
  });
  const tree = SwipeToStop({ language: "en", disabled: false, onStop: () => stops++ });
  tree.props.onLayout({ nativeEvent: { layout: { width: 300 } } });
  assert.equal(tree.props.onPress, undefined);
  assert.equal(gesture.onMoveShouldSetPanResponder(null, { dx: 6, dy: 0, numberActiveTouches: 1 }), false);
  assert.equal(gesture.onMoveShouldSetPanResponder(null, { dx: 12, dy: 20, numberActiveTouches: 1 }), false);
  gesture.onPanResponderRelease(null, { dx: 150, dy: 0 });
  gesture.onPanResponderTerminate();
  assert.equal(stops, 0);
  gesture.onPanResponderRelease(null, { dx: 237, dy: 8 });
  assert.equal(stops, 1);
  tree.props.onAccessibilityAction({ nativeEvent: { actionName: "activate" } });
  assert.equal(stops, 1);
  alert[2].find(button => button.style === "destructive").onPress();
  assert.equal(stops, 2);
});

test("connector 2 shows a busy status before confirmation and then only its own live readings", async () => {
  const snapshot = {
    station: { ...station, connectorCount: 2, connectors: [{ number: 1, status: "Available" }, { number: 2, status: "Charging" }] },
    connector: { number: 2, status: "Charging" }, deviceConnected: true, inUse: false, driverAccessMode: "Card", session: null,
  };
  let offline = false;
  const app = screen(async () => { if (offline) throw new Error("service_unavailable"); return snapshot; }, { initialConnector: 2 });
  app.render(); await app.refresh();
  const tree = app.render();
  const chips = nodes(tree, n => n.type === "Chip");
  assert.deepEqual(chips.map(n => n.props.title), ["Connector 1 · Available", "Connector 2 · Charging"]);
  assert.equal(chips[1].props.selected, true);
  assert.match(JSON.stringify(tree), /Connector in use/);
  assert.doesNotMatch(JSON.stringify(tree), /How to start charging/);
  const card = () => nodes(app.render(), n => n.type === "ChargingProgressCard")[0];
  assert.equal(card(), undefined);
  snapshot.session = { id: "session", status: "Charging", connectorId: 2, stoppedAt: null, energyKWh: 21.09, powerKW: 35.1, stateOfCharge: 37 };
  await app.refresh();
  assert.equal(card().props.session, snapshot.session);
  chips[1].props.onPress();
  assert.equal(card().props.session.energyKWh, 21.09);
  snapshot.station.connectors[1].status = "Available";
  await app.refresh();
  assert.equal(nodes(app.render(), n => n.type === "Chip")[1].props.title, "Connector 2");
  assert.equal(card().props.session.status, "Charging");
  snapshot.station.connectors[1].status = "Charging";
  offline = true;
  await assert.rejects(app.refresh(), /service_unavailable/);
  assert.doesNotMatch(JSON.stringify(app.render()), /Connector 1 · Available|Connector 2 · Charging/);
  offline = false;
  await app.refresh();
  assert.equal(nodes(app.render(), n => n.type === "Chip")[1].props.title, "Connector 2 · Charging");
  chips[0].props.onPress();
  app.render(); await app.refresh();
  assert.equal(card(), undefined);
});

test("a personal session displays its tariff snapshot instead of a later station price", async () => {
  const app = screen(async () => ({ station, deviceConnected: true, canConnect: false, inUse: false, connectionRequest: null,
    session: { id: "session", connectorId: 1, status: "Charging", stoppedAt: null, startedAt: "2026-10-18T10:00:00Z", unitPricePerKWh: .35, currency: "EUR", energyKWh: 1, powerKW: 22, stateOfCharge: null, cost: .35 } }));
  app.render(); await app.refresh();
  const values = nodes(app.render(), n => n.type === "Text").map(n => [n.props.children].flat().join(""));
  assert.ok(values.includes("0.35 EUR / kWh")); assert.ok(!values.includes("0.75 EUR / kWh"));
});

test("confirmed completion immediately removes the shortcut; pauses and another driver's session cannot", async () => {
  const ended = [];
  let value = { station, inUse: false, session: { id: "mine", connectorId: 1, stoppedAt: null, status: "PausedByVehicle" } };
  const app = screen(async () => value, { onSessionEnded: id => ended.push(id) });
  app.render(); await app.refresh(); assert.deepEqual(ended, []);
  value = { ...value, session: { ...value.session, status: "Completed", stoppedAt: "2026-10-18T14:30:00Z" } };
  await app.refresh(); assert.deepEqual(ended, ["mine"]);
  value = { ...value, inUse: true, session: { ...value.session, id: "other-driver" } };
  await app.refresh(); assert.deepEqual(ended, ["mine"]);
});

test("charging card receives fresh time, polling failures and recovery; another driver's session is hidden", async t => {
  const time = Date.parse("2026-10-18T10:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: time });
  let failure = false;
  const snapshot = { station, canConnect: false, inUse: false, session: { id: "session", connectorId: 1, stoppedAt: null, status: "Charging" } };
  const app = screen(async () => { if (failure) throw new Error("service_unavailable"); return snapshot; });
  const card = () => nodes(app.render(), n => n.type === "ChargingProgressCard")[0];
  app.render(); await app.refresh();
  assert.equal(card().props.stale, false);
  t.mock.timers.tick(120_000); await app.tick();
  assert.equal(card().props.now, time + 120_000);
  failure = true; await assert.rejects(app.refresh());
  assert.equal(card().props.stale, true);
  failure = false; await app.refresh();
  assert.equal(card().props.stale, false);
  snapshot.inUse = true; await app.refresh();
  assert.equal(card(), undefined);
});

const blocker = { stationId: "24eedf70-4774-4b4d-808e-8f91dbbc13ce", stationName: "Previous charger", connectorId: 1, state: "Waiting", expiresAt: "2099-01-01T00:00:00Z" };
const available = { station, canConnect: true, inUse: false, session: null, connectionRequest: null, deviceConnected: true };
test("waiting and disconnected-session conflicts lead to the actual charger without starting or stopping it", async () => {
  for (const state of ["Waiting", "Linked"]) {
    const opened = [], calls = [];
    const app = screen(async (path, token, method) => { calls.push(method); return { ...available, blockingConnection: { ...blocker, state } }; },
      { onOpenConnection: (id, connector) => opened.push([id, connector]) });
    app.render(); await app.refresh();
    const tree = app.render();
    assert.match(JSON.stringify(tree), /Previous charger/);
    assert.equal(nodes(tree, n => n.type === "Button" && /Prepare|Cancel|Stop/.test(n.props.title)).length, 0);
    nodes(tree, n => n.type === "Button" && n.props.title === (state === "Waiting" ? "Open waiting request" : "Open existing session"))[0].props.onPress();
    assert.deepEqual(opened, [[blocker.stationId, 1]]);
    assert.deepEqual(calls, ["GET"]);
    if (state === "Linked") assert.match(JSON.stringify(tree), /confirmation|station operator/);
  }
});

test("a conflict appearing between polls refreshes its recovery target instead of repeating the failed connection", async () => {
  let conflict = false;
  const calls = [];
  const app = screen(async (path, token, method) => {
    calls.push(method);
    if (method === "POST") { conflict = true; throw new Error("driver_already_connected"); }
    return { ...available, blockingConnection: conflict ? blocker : null };
  }, { onOpenConnection() {} });
  app.render(); await app.refresh();
  nodes(app.render(), n => n.type === "Button" && n.props.title === "Prepare charger connection")[0].props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["GET", "POST", "GET"]);
  assert.ok(nodes(app.render(), n => n.type === "Button" && n.props.title === "Open waiting request").length);
  assert.match(JSON.stringify(app.render()), /existing connection/);
});

test("only waiting expiry releases the navigation blocker; linked sessions survive its old expiry", async t => {
  const time = Date.parse("2026-10-18T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: time });
  let current = { ...blocker, expiresAt: new Date(time + 1000).toISOString() };
  const app = screen(async () => ({ ...available, blockingConnection: current }), { onOpenConnection() {} });
  app.render(); await app.refresh();
  assert.ok(nodes(app.render(), n => n.type === "Button" && n.props.title === "Open waiting request").length);
  t.mock.timers.tick(1000); await app.tick();
  assert.ok(nodes(app.render(), n => n.type === "Button" && n.props.title === "Prepare charger connection").length);
  current = { ...current, state: "Linked" }; await app.refresh();
  assert.ok(nodes(app.render(), n => n.type === "Button" && n.props.title === "Open existing session").length);
  current = null; await app.refresh();
  assert.ok(nodes(app.render(), n => n.type === "Button" && n.props.title === "Prepare charger connection").length);
});

test("an idle offline charger is polled every 30 seconds and returns to 5 seconds when it comes online or a start is pending", async () => {
  let value = { ...available, deviceConnected: false, canConnect: false };
  const app = screen(async () => value);
  app.render(); assert.equal(app.interval(), 5000);
  await app.refresh(); app.render();
  assert.equal(app.interval(), 30000);
  assert.match(JSON.stringify(app.render()), /Updates every 30 seconds/);
  value = { ...available, deviceConnected: true }; await app.refresh(); app.render();
  assert.equal(app.interval(), 5000);
  assert.match(JSON.stringify(app.render()), /Updates every 5 seconds/);
  value = { ...available, deviceConnected: false, connectionRequest: { expiresAt: "2099-01-01T00:00:00Z" } }; await app.refresh(); app.render();
  assert.equal(app.interval(), 5000);
  value = { ...available, deviceConnected: false, session: { id: "s", connectorId: 1, stoppedAt: null, status: "Charging" } }; await app.refresh(); app.render();
  assert.equal(app.interval(), 5000);
});

test("simulator requires the account capability, demo station and connect permission", async () => {
  for (const [canTestSimulator,isDemo,code,canConnect,expected] of [
    [false,true,"SIM-001",true,0],[true,false,"SIM-001",true,0],[true,true,"PHYSICAL",true,0],
    [true,true,"SIM-001",false,0],[true,true,"SIM-001",true,1]
  ]) {
    const app=screen(async()=>({station:{...station,isDemo,code},canConnect,deviceConnected:false,session:null}),{canTestSimulator});
    app.render(); await app.refresh();
    assert.equal(nodes(app.render(),n=>n.type==="Simulator").length,expected);
  }
});
test("a timed out start is blocked until another snapshot arrives",async()=>{
  let writes=0;
  const app=screen(async (_path,_token,method)=>{
    if(method==="POST"){writes++;throw Error("service_unavailable");}
    return {station,deviceConnected:true,session:null,connector:{status:"Available"}};
  });
  app.render(); await app.refresh();
  const start=()=>nodes(app.render(),n=>n.type==="Button"&&n.props.title==="Start charging")[0];
  start().props.onPress(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes,1); assert.equal(start(),undefined);
  await app.refresh(); assert.ok(start());
});
