import test from "node:test";
import assert from "node:assert/strict";
import { compile, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";

const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const user = { id: "driver", role: "DRIVER", language: "sq", version: 1, pushEnabled: false };
const defaults = path => path === "/me" ? user : path === "/driver/charging-sessions" ? { sessions: [{ id: "session", stationId: "station", connectorId: 1 }] } : [{ id: path }];
const find = (tree, type) => nodes(tree, node => node.type === type);
async function harness(response, startSignedIn = true) {
  const state = hooks(), effects = [];
  let captureEffects = true, poll;
  const savedSessions = [];
  const api = { request: response, readSession: async () => startSignedIn ? { token: "token", expiresAt: "2099-01-01T00:00:00Z" } : null, clearSession: async () => {}, saveSession: async session => savedSessions.push(session), subscribeSessionExpiry: () => () => {} };
  const dependencies = {
    react: { ...state.react, useEffect: fn => { if (captureEffects) effects.push(fn); } },
    "react/jsx-runtime": jsx,
    "react-native": Object.fromEntries(["ActivityIndicator", "Pressable", "StatusBar", "Text", "View"].map(name => [name, name])),
    "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView" },
    "expo-notifications": {},
    "./src/api": api,
    "./src/driver-data": compile("../../src/driver-data.ts", { "./api": api }),
    "./src/use-foreground-poll": { useForegroundPoll: callback => { poll = callback; } },
    "./src/push": { pushAvailable: false },
    "./src/wait-for-api": { waitForMobileApi: async () => true },
    "./src/ScanToCharge": { ScanToCharge: "ScanToCharge" },
    "./src/i18n": compile("../../src/i18n.ts"),
    "./src/ui": mockUI(Object.fromEntries(["Brand", "Button", "Notice", "Screen"].map(name => [name, name]))),
    "./src/theme": { ThemeProvider: "ThemeProvider" },
  };
  for (const name of ["AuthScreen", "OperationsScreen", "SettingsScreen", "StationsScreen", "StationChargingScreen", "ActiveChargingShortcut", "BottomNavigation", "HistoryScreen", "NotificationsScreen"]) dependencies[`./src/${name}`] = { [name]: name };
  const App = compile("../../App.tsx", dependencies).default;
  const Frame = nodes(App(), node => typeof node.type === "function")[0].type;
  const Content = nodes(Frame(), node => typeof node.type === "function")[0].type;
  const render = () => { state.reset(); return Content(); };
  render(); captureEffects = false;
  const cleanup = effects[0](); // Real startup flow with controlled storage and network.
  await tick();
  return { render, refresh: async () => { await poll(new AbortController().signal); await tick(); }, cleanup, savedSessions };
}

test("mobile starts in Albanian and uses the saved language after signing in", async () => {
  const guest = await harness(async path => defaults(path), false);
  assert.equal(find(guest.render(), "AuthScreen")[0].props.language, "sq");
  guest.cleanup();
  const english = await harness(async path => path === "/me" ? { ...user, language: "en" } : defaults(path));
  assert.equal(find(english.render(), "StationsScreen")[0].props.language, "en");
  english.cleanup();
});

test("both operator roles sign in once, restore and never mount driver controls", async () => {
  for (const role of ["ADMIN", "SUPERADMIN"]) {
    const requests = [], operator = { ...user, role };
    const response = async path => { requests.push(path); return path === "/me" ? operator : []; };
    const app = await harness(response, false);
    await find(app.render(), "AuthScreen")[0].props.onAuthenticated({ user:operator, accessToken:"admin-token", expiresAt:"2099-01-01T00:00:00Z" });
    await tick();
    assert.equal(app.savedSessions[0].token, "admin-token");
    const restored = await harness(response);
    for (const instance of [app,restored]) {
      assert.equal(find(instance.render(), "OperationsScreen")[0].props.user.role, role);
      assert.equal(find(instance.render(), "ActiveChargingShortcut").length,0);
      assert.equal(find(instance.render(), "StationsScreen").length,0);
      find(instance.render(),"BottomNavigation")[0].props.onSelect("history");
      assert.equal(find(instance.render(),"OperationsScreen")[0].props.sessions,true);
      find(instance.render(),"BottomNavigation")[0].props.onSelect("profile");
      await find(instance.render(),"SettingsScreen")[0].props.onLogout();
      assert.equal(find(instance.render(),"AuthScreen").length,1);
      instance.cleanup();
    }
    assert.ok(requests.every(path => ["/me","/me/notifications","/auth/logout"].includes(path)));
  }
});

test("a resolved QR opens the scanned connector and preserves its physical identity", async () => {
  const app = await harness(async path => defaults(path));
  find(app.render(), "StationsScreen")[0].props.scanAction.props.onOpenStation("target", 2, "Case-Sensitive");
  const screen = find(app.render(), "StationChargingScreen")[0];
  assert.equal(screen.props.stationId, "target");
  assert.equal(screen.props.initialConnector, 2);
  assert.equal(screen.props.expectedDeviceIdentity, "Case-Sensitive");
  screen.props.onConnectorChange(1);
  assert.equal(find(app.render(), "StationChargingScreen")[0].props.expectedDeviceIdentity, "Case-Sensitive");
  assert.equal(find(app.render(), "ScanToCharge").length, 0);
  screen.props.onBack();
  find(app.render(), "StationsScreen")[0].props.onSelect("target", 2);
  assert.equal(find(app.render(), "StationChargingScreen")[0].props.expectedDeviceIdentity, undefined);
  app.cleanup();
});

test("the station picker opens the chosen connector without resetting to the first one", async () => {
  const app = await harness(async path => defaults(path));
  find(app.render(), "StationsScreen")[0].props.onSelect("target", 2);
  const screen = find(app.render(), "StationChargingScreen")[0];
  assert.equal(screen.props.stationId, "target");
  assert.equal(screen.props.initialConnector, 2);
  app.cleanup();
});

test("cold start reveals stations and charging while the inbox is still pending", async () => {
  let finishInbox;
  const app = await harness(path => path === "/me/notifications" ? new Promise(resolve => { finishInbox = resolve; }) : Promise.resolve(defaults(path)));
  let tree = app.render();
  assert.equal(find(tree, "StationsScreen").length, 1);
  assert.equal(find(tree, "ActiveChargingShortcut")[0].props.stale, false);
  find(tree, "Pressable")[0].props.onPress();
  tree = app.render();
  assert.equal(find(tree, "NotificationsScreen").length, 0);
  assert.equal(find(tree, "ActivityIndicator").length, 1);
  finishInbox([]); await tick();
  assert.equal(find(app.render(), "NotificationsScreen").length, 1);
  app.cleanup();
});

test("an initial inbox failure shows retry instead of an empty inbox and recovers", async () => {
  let fail = true;
  const app = await harness(async path => {
    if (fail && path === "/me/notifications") throw new Error("service_unavailable");
    return defaults(path);
  });
  let tree = app.render();
  assert.equal(find(tree, "StationsScreen")[0].props.stale, false);
  find(tree, "Pressable")[0].props.onPress();
  tree = app.render();
  assert.equal(find(tree, "NotificationsScreen").length, 0);
  assert.ok(find(tree, "Notice").some(node => node.props.text));
  fail = false;
  find(tree, "Button")[0].props.onPress(); await tick();
  assert.deepEqual(find(app.render(), "NotificationsScreen")[0].props.notifications, defaults("/me/notifications"));
  app.cleanup();
});

test("a failed overview refresh does not block the independent history screen or fresh stations", async () => {
  let fail = false;
  const app = await harness(async path => {
    if (fail && ["/driver/history", "/driver/charging-sessions"].includes(path)) throw new Error("network_error");
    return defaults(path);
  });
  fail = true; await app.refresh();
  let tree = app.render();
  assert.equal(find(tree, "StationsScreen")[0].props.stale, false);
  assert.equal(find(tree, "ActiveChargingShortcut")[0].props.stale, true);
  find(tree, "BottomNavigation")[0].props.onSelect("history");
  tree = app.render();
  assert.equal(find(tree, "HistoryScreen")[0].props.token, "token");
  fail = false; await app.refresh();
  tree = app.render();
  assert.equal(find(tree, "ActiveChargingShortcut")[0].props.stale, false);
  assert.equal(find(tree, "Notice").length, 0);
  app.cleanup();
});

test("opening and closing notifications returns to the same charging connector", async () => {
  const app = await harness(async path => defaults(path));
  const point = "14eedf70-4774-4b4d-808e-8f91dbbc13ce";
  find(app.render(), "StationsScreen")[0].props.onSelect(point, 2, "CP-2");
  const bell = tree => find(tree, "Pressable").find(item => /njoftimet/i.test(item.props.accessibilityLabel ?? ""));
  bell(app.render()).props.onPress();
  const inbox = app.render();
  assert.equal(find(inbox, "NotificationsScreen").length, 1);
  assert.equal(find(inbox, "StationChargingScreen").length, 0);
  bell(inbox).props.onPress();
  const active = find(app.render(), "StationChargingScreen")[0].props;
  assert.equal(active.stationId, point);
  assert.equal(active.initialConnector, 2);
  assert.equal(active.expectedDeviceIdentity, "CP-2");
  app.cleanup();
});
