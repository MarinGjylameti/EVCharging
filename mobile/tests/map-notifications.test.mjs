import test from "node:test";
import assert from "node:assert/strict";
import { compile, compileStationData, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";

const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const history = compile("../../../shared/history.ts");
const directions = compile("../../../shared/map-directions.ts");
const geometry = compile("../../../shared/map-geometry.ts");
const scene = compile("../../src/map-scene.ts", { "../../shared/map-geometry": geometry });
const camera = compile("../../src/map-camera.ts", { "../../shared/map-geometry": geometry });
const mapModules = { "./map-camera": camera, "./MapTile": { MapTile: "MapTile" },
  "./AppleStationMap": { hasAppleStationMap: false } };
const locationModule = { "../../shared/map-geometry": geometry, "./map-location": { readInitialLocation: async () => null } };
const stationsData = compileStationData();
const notificationsData = compile("../../src/notification-data.ts", { "../../shared/history": history });
const ui = mockUI(Object.fromEntries(["Field", "Sheet", "Button", "Card", "ChoiceField", "Chip", "Notice", "Screen"].map(name => [name, name])));
class ValueXY {
  constructor(value, config) { assert.equal(config.useNativeDriver, true); this.x = {}; this.y = {}; this.setValue(value); }
  setValue(value) { this.x.value = value.x; this.y.value = value.y; }
  getTranslateTransform() { return [{ translateX: this.x }, { translateY: this.y }]; }
}
const native = { Animated: { View: "AnimatedView", ValueXY }, Text: "Text", View: "View", Pressable: "Pressable", Image: "Image", Platform: { OS: "ios" }, StyleSheet: { create: styles => styles } };
const mapReact = state => ({ ...state.react, useLayoutEffect: effect => effect() });
const markerLeft = tree => {
  const canvas = nodes(tree, n => n.type === "AnimatedView")[0].props.style;
  return canvas.left + canvas.transform[0].translateX.value + nodes(tree, n => n.type === "Pressable" && n.props.accessibilityLabel?.includes("Central"))[0].props.style.left;
};
const i18n = compile("../../src/i18n.ts");
const station = { id: "station", name: "Central", address: "Central road", connectorType: "Type 2", connectorCount: 2, latitude: 41.3275, longitude: 19.8187, status: "Available", city: "Tirana", powerKW: 22, pricePerKWh: .35, currency: "EUR" };

test("map preference survives a new read and invalid values default to Google", async () => {
  let stored = "invalid";
  const preference = compile("../../src/map-preference.ts", { "../../shared/map-directions": directions,
    "expo-secure-store": { getItemAsync: async () => stored, setItemAsync: async (_key, value) => { stored = value; } },
  });
  assert.equal(await preference.readMapProvider(), "google");
  await preference.saveMapProvider("apple"); assert.equal(await preference.readMapProvider(), "apple");
});

test("map taps show details first; explicit navigation uses the saved app, falls back and coalesces taps", async () => {
  const state = hooks(), opened = [];
  const { StationsScreen } = compile("../../src/StationsScreen.tsx", {
    ...locationModule,
    react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Linking: { openURL: async url => { opened.push(url); if (url.startsWith("comgooglemaps:")) throw Error("Not installed"); } } },
    "./ui": ui, "./i18n": i18n, "./station-data": stationsData, "./StationMap": { StationMap: "StationMap", hasAppleStationMap: true }, "./StationSummaryCard": { StationSummaryCard: "StationSummaryCard" }, "./map-preference": { readMapProvider: async () => "google" },
  });
  const render = () => { state.reset(); return StationsScreen({ stations: [station], language: "en", refresh() {}, onSelect() {} }); };
  let tree = render(); const map = nodes(tree, n => n.type === "StationMap")[0];
  const hasFloatingToolbar = view => nodes(view, node => node.type === "View" && Array.isArray(node.props.style)
    && node.props.style.some(style => style?.position === "absolute" && style?.top === 8)).length === 1;
  assert.equal(hasFloatingToolbar(tree), true);
  map.props.onSelect(station); await tick(); assert.equal(opened.length, 0);
  tree = render();
  const details = nodes(tree, n => n.type === "StationSummaryCard")[0];
  details.props.onNavigate(); details.props.onNavigate(); await tick();
  assert.equal(opened.length, 2); assert.match(opened[0], /^comgooglemaps:/); assert.match(opened[1], /^https:\/\/www.google.com/);
  nodes(tree, n => n.props.accessibilityRole === "tab" && n.props.accessibilityLabel === "List")[0].props.onPress();
  assert.equal(nodes(render(), n => n.type === "StationMap").length, 0);
  assert.equal(hasFloatingToolbar(render()), false);
});

test("native map renders only valid stations, fits their coordinates and exposes navigation targets", () => {
  const state = hooks(), selected = [];
  const { StationMap } = compile("../../src/StationMap.tsx", {
    ...mapModules,
    react: mapReact(state), "react/jsx-runtime": jsx, "react-native": { ...native, PanResponder: { create: () => ({ panHandlers: {} }) } },
    "../../shared/map-geometry": geometry, "./map-scene": scene, "./station-data": stationsData, "./ui": ui,
  });
  const all = [{ ...station, connectors: [{ number: 1, status: "Available" }, { number: 2, status: "Charging" }] }, { ...station, id: "invalid", latitude: NaN }];
  const render = () => { state.reset(); return StationMap({ stations: all, language: "en", stale: false, selectedId: station.id, onSelect: value => selected.push(value.id), onInteraction() {} }); };
  let tree = render(); nodes(tree, n => n.type === "View" && n.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { width: 360 } } }); tree = render();
  const markers = nodes(tree, n => n.type === "Pressable" && n.props.accessibilityLabel?.includes("Central"));
  assert.equal(markers.length, 1); markers[0].props.onPress(); assert.deepEqual(selected, ["station"]);
  assert.match(markers[0].props.accessibilityLabel, /1\/2 available/);
  assert.deepEqual(nodes(markers[0], n => n.type === "Text").map(n => n.props.children), ["ϟ", "1/2"]);
  assert.equal(markers[0].props.accessibilityState.selected, true);
  const tiles = nodes(tree, n => n.type === "MapTile"); assert.ok(tiles.length > 0 && tiles.length < 16);
  assert.match(tiles[0].props.url, /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
  assert.match(JSON.stringify(tree), /OpenStreetMap contributors/);
  assert.match(JSON.stringify(tree), /no valid coordinates/);
});

test("Apple Maps loads only in an iOS binary with the native module", () => {
  const load = (os, available) => {
    const calls = [];
    const module = compile("../../src/AppleStationMap.tsx", {
      react: hooks().react, "react/jsx-runtime": jsx, "react-native": { ...native, Platform: { OS: os } },
      expo: {
        requireOptionalNativeModule: name => { calls.push(name); return available ? {} : null; },
        requireNativeView: name => { calls.push(name); return "AppleMapView"; },
      },
      "../../shared/map-geometry": geometry, "./map-camera": camera, "./station-data": stationsData, "./ui": ui,
    });
    return [module.hasAppleStationMap, calls];
  };
  assert.deepEqual(load("android", true), [false, []]);
  assert.deepEqual(load("ios", false), [false, ["GreenChargeAppleMaps"]]);
  assert.deepEqual(load("ios", true), [true, ["GreenChargeAppleMaps", "GreenChargeAppleMaps"]]);
});

test("Apple Maps keeps station details, status pins, and the native camera center in the shared map session", () => {
  const state = hooks(), selected = [];
  const { AppleStationMap } = compile("../../src/AppleStationMap.tsx", {
    react: mapReact(state), "react/jsx-runtime": jsx, "react-native": native,
    expo: { requireOptionalNativeModule: () => ({}), requireNativeView: () => "AppleMapView" },
    "../../shared/map-geometry": geometry, "./map-camera": camera, "./station-data": stationsData, "./ui": ui,
  });
  const mapSession = {}, nearby = { latitude: 41.33, longitude: 19.82 };
  const render = () => {
    state.reset();
    return AppleStationMap({ stations: [station, { ...station, id: "invalid", latitude: NaN }], language: "en",
      stale: false, location: nearby, mapSession, onSelect: value => selected.push(value.id) });
  };
  const tree = render();
  nodes(tree, node => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { width: 390, height: 640 } } });
  render();
  const view = nodes(render(), node => node.type === "AppleMapView")[0];
  assert.deepEqual(view.props.initialLocation, nearby);
  assert.deepEqual(view.props.pins.map(pin => [pin.id, pin.color]), [[station.id, "#008443"]]);
  assert.equal(view.props.camera.zoom, 15);
  view.props.onStationSelected({ nativeEvent: { id: station.id } });
  assert.deepEqual(selected, [station.id]);
  view.props.onCameraChanged({ nativeEvent: { latitude: 41.4, longitude: 19.9, zoom: 13, interactive: true } });
  assert.deepEqual(mapSession, { view: { center: { latitude: 41.4, longitude: 19.9 }, zoom: 13 }, focused: true, interacted: true });
  assert.equal(nodes(render(), node => node.type === "AppleMapView")[0].props.camera.zoom, 15);
});

test("map tiles identify GreenCharge, reuse HTTP caching and never render a 403 image", async t => {
  const state = hooks(), requests = [], url = "https://tile.openstreetmap.org/15/18188/12242.png";
  let effect, errors = 0, closed = 0, decoded = 0;
  const responses = [200, 403].map(status => ({
    ok: status === 200, headers: new Headers({ "content-type": "image/png" }),
    blob: async () => ({ size: 4, type: "", close: () => { closed++; }, slice: (start, end, type) => new Blob(["tile".slice(start, end)], { type }) }),
  }));
  t.mock.method(globalThis, "fetch", async (target, options) => {
    requests.push({ target, options });
    return responses.shift();
  });
  const fileReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsDataURL(blob) { decoded++; assert.equal(blob.type, "image/png"); this.result = "data:image/png;base64,dGlsZQ=="; this.onload(); }
  };
  t.after(() => {
    if (fileReader) globalThis.FileReader = fileReader;
    else delete globalThis.FileReader;
  });
  const { MapTile } = compile("../../src/MapTile.tsx", {
    react: { ...state.react, useEffect: run => { effect = run; } }, "react/jsx-runtime": jsx, "react-native": native,
  });
  const onError = () => { errors++; };
  const render = () => { state.reset(); return MapTile({ url, style: {}, onError }); };
  assert.equal(render(), null);
  const cleanup = effect(); await tick();
  assert.match(render().props.source.uri, /^data:image\/png/);
  assert.equal(requests[0].target, url);
  assert.match(requests[0].options.headers["User-Agent"], /^greencharge .*al\.evcharging\.mobile/);
  assert.equal(requests[0].options.cache, undefined);
  cleanup(); assert.equal(requests[0].options.signal.aborted, true);
  const retry = effect(); await tick(); retry();
  assert.deepEqual({ decoded, errors, closed }, { decoded: 1, errors: 1, closed: 2 });
});

function stationsScreen() {
  const state = hooks(), opened = [];
  const { StationsScreen } = compile("../../src/StationsScreen.tsx", {
    ...locationModule,
    react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Linking: { openURL: () => assert.fail("Map selection must not navigate") } },
    "./ui": ui, "./i18n": i18n, "./station-data": stationsData, "./StationMap": { StationMap: "StationMap" },
    "./StationSummaryCard": { StationSummaryCard: "StationSummaryCard" }, "./map-preference": { readMapProvider: async () => "google" },
  });
  return { opened, render: stations => { state.reset(); return StationsScreen({ stations, language: "en", refresh() {}, onSelect: (id, connector) => opened.push([id, connector]) }); } };
}

test("all station filters start hidden, preserve applied choices when collapsed, and can be reset", () => {
  const { render } = stationsScreen();
  const stations = [station, { ...station, id: "second", city: "Durres", powerKW: 50 }];
  let tree = render(stations);
  const filterButton = tree => nodes(tree, n => n.props.accessibilityLabel === "Filters")[0];
  assert.equal(filterButton(tree).props.accessibilityState.expanded, false);
  assert.equal(nodes(tree, n => n.type === "ChoiceField" || n.type === "Chip").length, 0);
  filterButton(tree).props.onPress(); tree = render(stations);
  assert.equal(nodes(tree, n => n.type === "ChoiceField").length, 2);
  nodes(tree, n => n.type === "ChoiceField" && n.props.label === "City")[0].props.onChange("Durres");
  tree = render(stations);
  nodes(tree, n => n.type === "Button" && n.props.title === "Show 1 station")[0].props.onPress();
  tree = render(stations);
  assert.equal(nodes(tree, n => n.type === "ChoiceField" || n.type === "Chip").length, 0);
  assert.deepEqual(nodes(tree, n => n.type === "StationMap")[0].props.stations.map(s => s.id), ["second"]);
  filterButton(tree).props.onPress(); tree = render(stations);
  assert.equal(nodes(tree, n => n.type === "ChoiceField" && n.props.label === "City")[0].props.value, "Durres");
  nodes(tree, n => n.type === "Button" && n.props.title === "Reset filters")[0].props.onPress();
  assert.equal(nodes(render(stations), n => n.type === "StationMap")[0].props.stations.length, 2);
});

test("station selection reveals current details and only the explicit charging action opens the station", () => {
  const { render, opened } = stationsScreen();
  const stations = [station, { ...station, id: "second", name: "Second" }];
  let tree = render(stations);
  assert.equal(nodes(tree, n => n.type === "StationSummaryCard").length, 0);
  nodes(tree, n => n.type === "StationMap")[0].props.onSelect(stations[1]);
  tree = render(stations);
  const detail = nodes(tree, n => n.type === "StationSummaryCard")[0];
  assert.equal(detail.props.station.id, "second"); assert.deepEqual(opened, []);
  assert.equal(nodes(tree, n => n.type === "Sheet").length, 1);
  tree = render([station, { ...stations[1], status: "Occupied" }]);
  assert.equal(nodes(tree, n => n.type === "StationSummaryCard")[0].props.station.status, "Occupied");
  assert.equal(nodes(tree, n => n.type === "Sheet").length, 1);
  detail.props.onOpen(2); assert.deepEqual(opened, [["second", 2]]);
  detail.props.onClose(); assert.equal(nodes(render(stations), n => n.type === "StationSummaryCard").length, 0);
});

test("a single station leaves the map visible until tapped and respects closing the sheet", () => {
  const { render } = stationsScreen();
  const map = render([station]);
  assert.equal(nodes(map, n => n.type === "Sheet").length, 0);
  nodes(map, n => n.type === "StationMap")[0].props.onSelect(station);
  const tree = render([station]);
  const detail = nodes(tree, n => n.type === "StationSummaryCard")[0];
  assert.equal(detail.props.station.id, station.id);
  detail.props.onClose(); assert.equal(nodes(render([station]), n => n.type === "StationSummaryCard").length, 0);
});

test("Albania notification dates and 24-hour times handle midnight and daylight saving", () => {
  assert.equal(notificationsData.notificationDay("2026-10-17T22:30:00Z"), "2026-10-18");
  assert.equal(notificationsData.notificationTime("2026-10-17T22:30:00Z"), "00:30");
  assert.equal(notificationsData.notificationTime("2026-01-15T12:43:00Z"), "13:43");
  assert.equal(notificationsData.notificationTime("2026-07-15T12:43:00Z"), "14:43");
  assert.equal(notificationsData.notificationTime("2026-10-25T00:30:00Z"), "02:30");
  assert.equal(notificationsData.notificationTime("2026-10-25T01:30:00Z"), "02:30");
  assert.equal(notificationsData.notificationTime("bad"), "—");
});

test("map gestures pan and pinch continuously, coalesce frames and release page scrolling", t => {
  const originals = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame], frames = new Map(); let frameId = 0;
  globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  t.after(() => {
    for (const [index, name] of ["requestAnimationFrame", "cancelAnimationFrame"].entries()) {
      if (originals[index]) globalThis[name] = originals[index]; else delete globalThis[name];
    }
  });
  const drawFrame = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); };
  const state = hooks(), interactions = []; let responder;
  const { StationMap } = compile("../../src/StationMap.tsx", {
    ...mapModules,
    react: mapReact(state), "react/jsx-runtime": jsx, "react-native": { ...native, PanResponder: { create: value => { responder = value; return { panHandlers: {} }; } } },
    "../../shared/map-geometry": geometry, "./map-scene": scene, "./station-data": stationsData, "./ui": ui,
  });
  const render = (status = "Available") => { state.reset(); return StationMap({ stations: [{ ...station, status }], language: "en", stale: false, onSelect() {}, onInteraction: value => interactions.push(value) }); };
  let tree = render(); nodes(tree, n => n.type === "View" && n.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { width: 360 } } }); tree = render();
  const before = markerLeft(tree), touches = x => ({ nativeEvent: { touches: [{ pageX: x, pageY: 100 }] } });
  responder.onPanResponderGrant(touches(100)); responder.onPanResponderMove(touches(110)); responder.onPanResponderMove(touches(130));
  assert.ok(Math.abs(markerLeft(tree) - before - 30) < .001, "native translation follows the finger before a React render");
  assert.equal(frames.size, 1); drawFrame(); tree = render("Occupied");
  assert.ok(Math.abs(markerLeft(tree) - before - 30) < .001);
  responder.onPanResponderRelease(); assert.deepEqual(interactions, [true, false]);
  const pinch = (a, b) => ({ nativeEvent: { touches: [{ pageX: a, pageY: 100 }, { pageX: b, pageY: 100 }] } });
  assert.equal(responder.onStartShouldSetPanResponder(pinch(100, 200)), true);
  responder.onPanResponderGrant(pinch(100, 200)); responder.onPanResponderMove(pinch(90, 210)); drawFrame();
  tree = render();
  const scaledTile = nodes(tree, n => n.type === "MapTile")[0];
  assert.match(scaledTile.props.url, /\/15\//);
  assert.ok(Math.abs(scaledTile.props.style.width - 256 * 1.2) < .001);
  responder.onPanResponderMove(pinch(50, 250)); drawFrame();
  tree = render(); assert.match(nodes(tree, n => n.type === "MapTile")[0].props.url, /\/16\//);
  responder.onPanResponderMove(pinch(70, 230)); responder.onPanResponderTerminate();
  assert.equal(frames.size, 0); assert.equal(interactions.at(-1), false);
  tree = render();
  const releasedTile = nodes(tree, n => n.type === "MapTile")[0];
  assert.match(releasedTile.props.url, /\/15\//);
  assert.ok(Math.abs(releasedTile.props.style.width - 256 * 1.6) < .001);
});

const notifications = Array.from({ length: 12 }, (_, i) => ({ id: String(i), createdAt: `2026-10-${i < 10 ? "18" : "17"}T${String(i).padStart(2, "0")}:00:00Z`, text: { title: "Charge complete", body: "Completed" } }));
test("notifications sort newest first, filter on the Albanian day and clamp pagination", () => {
  const first = notificationsData.notificationPage(notifications, "", 1);
  assert.equal(first.items.length, 8); assert.equal(first.items[0].id, "9");
  assert.equal(notificationsData.notificationPage(notifications, "", 99).page, 2);
  assert.equal(notificationsData.notificationPage(notifications, "2026-10-17", 1).total, 2);
  assert.equal(notificationsData.notificationPage(notifications, "2026-10-19", 1).total, 0);
});

test("notifications display eight cards and selecting a day resets the page", () => {
  const state = hooks();
  const { NotificationsScreen } = compile("../../src/NotificationsScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": native, "./ui": ui, "./i18n": i18n,
    "../../shared/history": history, "./notification-data": notificationsData,
  });
  const render = () => { state.reset(); return NotificationsScreen({ notifications, language: "en", refresh() {} }); };
  let tree = render(); assert.equal(nodes(tree, n => n.type === "Card").length, 8);
  nodes(tree, n => n.type === "Button" && n.props.title === "Older →")[0].props.onPress(); tree = render();
  assert.equal(nodes(tree, n => n.type === "Card").length, 4);
  nodes(tree, n => n.type === "ChoiceField")[0].props.onChange("2026-10-18"); tree = render();
  assert.equal(nodes(tree, n => n.type === "Card").length, 8);
  assert.match(JSON.stringify(tree), /Albania time/);
});

function mapHarness(platform = "ios", mapSession = {}) {
  const state = hooks(), interactions = []; let responder, writes = 0;
  const { StationMap } = compile("../../src/StationMap.tsx", {
    ...mapModules, "./map-scene": scene, "../../shared/map-geometry": geometry, "./station-data": stationsData, "./ui": ui,
    react: { ...mapReact(state), useState: initial => { const [value, set] = state.react.useState(initial); return [value, next => { writes++; set(next); }]; } },
    "react/jsx-runtime": jsx, "react-native": { ...native, Platform: { OS: platform }, PanResponder: { create: value => { responder = value; return { panHandlers: {} }; } } },
  });
  const onInteraction = value => interactions.push(value);
  const render = (props = {}) => { state.reset(); return StationMap({ stations: [station], language: "en", stale: false, mapSession, onSelect() {}, onInteraction, ...props }); };
  const mount = (props = {}) => {
    const tree = render(props);
    nodes(tree, n => n.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { width: 360 } } }); render(props);
    return render(props);
  };
  return { render, mount, mapSession, interactions, get responder() { return responder; }, get writes() { return writes; } };
}

function animationFrames(t) {
  const originals = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame], frames = new Map(); let id = 0;
  globalThis.requestAnimationFrame = fn => { frames.set(++id, fn); return id; };
  globalThis.cancelAnimationFrame = key => frames.delete(key);
  t.after(() => { [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = originals; });
  return { frames, draw() { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); } };
}
const touch = (...xs) => ({ nativeEvent: { touches: xs.map(x => ({ pageX: x, pageY: 160 })) } });

for (const platform of ["ios", "android"]) {
  test(`${platform}: panning tracks touch-down without React updates for every move and rebases finger changes`, t => {
    const clock = animationFrames(t), harness = mapHarness(platform), tree = harness.mount();
    const viewport = nodes(tree, n => n.props.onLayout)[0];
    let measured; viewport.props.ref.current = { measureInWindow: fn => { measured = fn; } };
    const start = markerLeft(tree), writes = harness.writes;
    viewport.props.onTouchStart(touch(100));
    harness.responder.onPanResponderGrant(touch(104));
    measured(20, 80); // Measurement arriving after grant must not change the drag delta.
    harness.responder.onPanResponderMove(touch(105));
    assert.ok(Math.abs(markerLeft(tree) - start - 5) < .001);
    clock.draw(); assert.equal(harness.writes, writes, "same visible tiles require no React state update");
    harness.responder.onPanResponderStart(touch(105, 205));
    harness.responder.onPanResponderMove(touch(115, 215));
    assert.ok(Math.abs(markerLeft(tree) - start - 15) < .001);
    harness.responder.onPanResponderEnd(touch(115));
    harness.responder.onPanResponderMove(touch(125));
    assert.ok(Math.abs(markerLeft(tree) - start - 25) < .001);
    harness.responder.onPanResponderTerminate();
    assert.equal(clock.frames.size, 0); assert.equal(harness.interactions.at(-1), false);
    const next = harness.render(); assert.ok(Math.abs(markerLeft(next) - start - 25) < .001);
  });

  test(`${platform}: initial location fits once; later location/status/filter updates and remounts preserve manual view`, () => {
    const harness = mapHarness(platform), location = { latitude: 52.52, longitude: 13.405 };
    let tree = harness.mount({ location });
    assert.equal(harness.mapSession.focused, true);
    assert.deepEqual(harness.mapSession.view, camera.initialMapView([station], location, 360, 360));
    nodes(tree, n => n.props.accessibilityLabel === "Zoom in")[0].props.onPress();
    const chosen = JSON.stringify(harness.mapSession.view);
    harness.render({ location: station, stations: [{ ...station, status: "Charging" }] });
    harness.render({ location: station, stations: [{ ...station, id: "another", longitude: 20 }] });
    assert.equal(JSON.stringify(harness.mapSession.view), chosen);
    const returned = mapHarness(platform, harness.mapSession); returned.mount({ location });
    assert.equal(JSON.stringify(returned.mapSession.view), chosen);
  });
}

test("a location fix arriving after a touch never steals the map; expired estimates never clutter its pins", () => {
  const harness = mapHarness(), tree = harness.mount();
  nodes(tree, n => n.props.onLayout)[0].props.onTouchStart(touch(100));
  const before = JSON.stringify(harness.mapSession.view);
  const next = harness.render({ location: { latitude: 52.52, longitude: 13.405 }, stations: [{ ...station, status: "Charging", availabilityForecast: { estimatedAvailableAt: "2099-01-01T00:00:00Z" } }] });
  assert.equal(JSON.stringify(harness.mapSession.view), before);
  assert.equal(nodes(next, n => n.type === "Text" && /min/.test(String(n.props.children))).length, 0);
  assert.equal(nodes(next, n => n.props.accessibilityLabel === "Your location at opening").length, 1);
});

test("search matches Albanian names without diacritics and keeps the same results in List", () => {
  const { render } = stationsScreen();
  const stations = [station,{ ...station,id:"other",name:"Shëtitorja",city:"Durrës" }];
  nodes(render(stations),n=>n.props.accessibilityLabel==="Filters")[0].props.onPress();
  nodes(render(stations),n=>n.type==="Field")[0].props.onChangeText("SHETITORJA");
  const tree = render(stations);
  assert.deepEqual(nodes(tree,n=>n.type==="StationMap")[0].props.stations.map(s=>s.id),["other"]);
  nodes(tree,n=>n.type==="Sheet")[0].props.onClose();
  nodes(render(stations),n=>n.props.accessibilityLabel==="List")[0].props.onPress();
  assert.deepEqual(nodes(render(stations),n=>n.type==="StationSummaryCard").map(n=>n.props.station.id),["other"]);
});
