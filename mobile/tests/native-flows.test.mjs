import test from "node:test";
import assert from "node:assert/strict";
import { compile, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";
import { historyPageFixture } from "../../tests/helpers/history-page.mjs";
const tick = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test("foreground polling stops in the background, aborts pending reads and resumes immediately", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let effect, listener, removed = false; const signals = [];
  const { useForegroundPoll } = compile("../../src/use-foreground-poll.ts", { "./live-events": { subscribeLive: () => () => {} },
    react: { useRef: value => ({ current: value }), useEffect: run => { effect ??= run; } },
    "react-native": { AppState: { currentState: "active", addEventListener: (_, fn) => { listener = fn; return { remove: () => { removed = true; } }; } } },
  });
  useForegroundPoll(async signal => { signals.push(signal); }, 5000); const cleanup = effect(); await tick();
  assert.equal(signals.length, 1); listener("background"); assert.equal(signals[0].aborted, true);
  t.mock.timers.tick(15000); await tick(); assert.equal(signals.length, 1);
  listener("active"); await tick(); assert.equal(signals.length, 2);
  t.mock.timers.tick(5000); await tick(); assert.equal(signals.length, 3);
  cleanup(); assert.equal(signals[2].aborted, true); assert.equal(removed, true);
  t.mock.timers.tick(15000); await tick(); assert.equal(signals.length, 3);
});
test("foreground polling never overlaps slow requests", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); let effect, resolve, calls = 0;
  const { useForegroundPoll } = compile("../../src/use-foreground-poll.ts", { "./live-events": { subscribeLive: () => () => {} },
    react: { useRef: value => ({ current: value }), useEffect: run => { effect ??= run; } },
    "react-native": { AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) } },
  });
  useForegroundPoll(() => { calls++; return new Promise(done => { resolve = done; }); }, 5000);
  const cleanup = effect(); t.mock.timers.tick(20000); assert.equal(calls, 1);
  resolve(); await tick(); t.mock.timers.tick(5000); assert.equal(calls, 2); cleanup(); resolve(); await tick();
});
function pushClient({ ios = false, pushEnabled = true, ownership = "standalone", projectId = "11111111-2222-3333-4444-555555555555", permission = { granted: false, canAskAgain: true }, requested = { granted: true } } = {}) {
  const events = [];
  let handlers = 0;
  const notifications = { setNotificationHandler() { handlers++; }, AndroidImportance: { DEFAULT: 3 }, IosAuthorizationStatus: { PROVISIONAL: 3 },
    setNotificationChannelAsync: async () => events.push("channel"), getPermissionsAsync: async () => { events.push("permission"); return permission; }, requestPermissionsAsync: async () => { events.push("request"); return requested; },
    getExpoPushTokenAsync: async () => { events.push("expo-token"); return { data: "ExponentPushToken[test]" }; },
  };
  const client = compile("../../src/push.ts", { "react-native": { Platform: { OS: ios ? "ios" : "android" } }, "expo-constants": { default: { easConfig: { projectId }, appOwnership: ownership, expoConfig: { extra: { pushEnabled } } } }, "expo-device": { isDevice: true }, "expo-notifications": notifications,
    "./api": { request: async (...args) => events.push(args) },
  });
  return { ...client, events, handlers };
}

test("UI previews never initialize push handlers, request permissions or register a device", async () => {
  const client = pushClient({ pushEnabled: false });
  assert.equal(client.pushAvailable, false); assert.equal(client.handlers, 0);
  await client.registerPush("driver-token", false);
  await assert.rejects(client.registerPush("driver-token", true), /pushSetup/);
  assert.deepEqual(client.events, []);
});
test("Android creates its notification channel before requesting permission", async () => {
  const client = pushClient(); await client.registerPush("driver-token", true);
  assert.deepEqual(client.events.slice(0, 4), ["channel", "permission", "request", "expo-token"]);
  assert.deepEqual(client.events[4], ["/me/devices", "driver-token", "POST", { token: "ExponentPushToken[test]", platform: "android" }]);
});
test("provisional iOS notification permissions work without prompting again", async () => {
  const client = pushClient({ ios: true, permission: { granted: false, ios: { status: 3 } } }); await client.registerPush("driver-token", false);
  assert.deepEqual(client.events.slice(0, 2), ["permission", "expo-token"]);
});

test("background push registration respects declined permission without interrupting charging", async () => {
  const client = pushClient({ permission: { granted: false, canAskAgain: false } });
  await client.registerPush("driver-token", false);
  assert.deepEqual(client.events, ["channel", "permission"]);
  const preview = pushClient({ ownership: "expo" });
  await preview.registerPush("driver-token", false);
  assert.deepEqual(preview.events, []);
});
test("push rejects Expo Go and missing project IDs; denied permissions never register a token", async () => {
  for (const settings of [{ ownership: "expo" }, { projectId: "" }]) { const client = pushClient(settings); await assert.rejects(client.registerPush("driver-token", true), /pushSetup/); assert.equal(client.events.length, 0); }
  const client = pushClient({ permission: { granted: false, canAskAgain: false } }); await assert.rejects(client.registerPush("driver-token", true), /pushDenied/);
  assert.deepEqual(client.events, ["channel", "permission"]);
});
const ui = mockUI(Object.fromEntries(["Button", "Card", "ChoiceField", "Chip", "Field", "Icon", "Notice", "Screen", "Sheet"].map(name => [name, name])));
const historyData = compile("../../../shared/history.ts"), i18n = compile("../../src/i18n.ts");
const native = { Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", View: "View", Platform: { OS: "ios" }, StyleSheet: { create: styles => styles } };
const accountModules = { "./PrivacyLinks": { usePrivacyPolicy: () => ({ url: "https://client-evcharging.al/privacy", error: "", open() {} }) },
  "./map-preference": {}, "./ProfileScreen": { ProfileScreen: "ProfileScreen", AccountModal: "AccountModal" } };

test("UI preview explains unavailable push and language changes retain the account's push preference", async () => {
  const state = hooks(), requests = [];
  const user = { language: "en", pushEnabled: true, version: 4, role: "DRIVER" };
  const { SettingsScreen } = compile("../../src/SettingsScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Switch: "Switch" }, "./ui": ui, "./i18n": i18n,
    ...accountModules, "./push": { pushAvailable: false, registerPush: async () => assert.fail("Preview must not register push") },
    "./api": { request: async (...args) => { requests.push(args); return user; } },
  });
  const render = () => { state.reset(); return SettingsScreen({ user, token: "driver-token", onUpdate() {}, onLogout() {}, onExpired() {}, refresh() {} }); };
  const tree = render();
  const toggle = nodes(tree, item => item.type === "Switch")[0];
  assert.equal(toggle.props.disabled, true); assert.equal(toggle.props.value, false);
  assert.match(toggle.props.accessibilityHint, /not enabled in this preview build/);
  nodes(tree, item => item.props.accessibilityLabel === "Language, English")[0].props.onPress();
  nodes(render(), item => item.props.accessibilityRole === "radio" && item.props.accessibilityLabel === "Shqip")[0].props.onPress(); await tick();
  assert.deepEqual(requests, [["/me/settings", "driver-token", "PATCH", { language: "sq", pushEnabled: true, version: 4 }]]);
});

test("appearance settings offer each mode and save it locally without updating the account", async () => {
  const choices = [];
  const state = hooks();
  const { SettingsScreen } = compile("../../src/SettingsScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Switch: "Switch" },
    "./ui": { ...ui, useUI: () => ({ ...ui.useUI(), preference: "auto", setPreference: async option => choices.push(option) }) },
    "./i18n": i18n, ...accountModules,
    "./push": { pushAvailable: false }, "./api": { request: async () => assert.fail("Theme is a device preference") },
  });
  const render = () => { state.reset(); return SettingsScreen({ user: { language: "sq" }, token: "driver-token" }); };
  nodes(render(), item => item.props.accessibilityLabel === "Pamja, Auto")[0].props.onPress();
  const appearance = nodes(render(), item => item.props.accessibilityRole === "radio");
  assert.deepEqual(appearance.map(option => [option.props.accessibilityLabel, option.props.accessibilityState.checked]), [["E çelët", false], ["E errët", false], ["Auto", true]]);
  appearance[1].props.onPress();
  await tick();
  assert.deepEqual(choices, ["dark"]);
});

test("native account deletion asks for the password and explicit confirmation before posting", async () => {
  const state = hooks(), requests = [], alerts = [];
  let deleted = 0;
  const user = { language: "en", pushEnabled: false, version: 1, role: "DRIVER", email: "driver@example.com" };
  const { SettingsScreen } = compile("../../src/SettingsScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx,
    "react-native": { ...native, Switch: "Switch", Alert: { alert: title => alerts.push(title) } },
    "./ui": ui, "./i18n": i18n, ...accountModules, "./push": { pushAvailable: false },
    "./api": { request: async (...args) => requests.push(args) },
  });
  const render = () => { state.reset(); return SettingsScreen({ user, token: "driver-token", onDeleted: async () => { deleted++; } }); };
  const button = title => nodes(render(), item => item.type === "Button" && item.props.title === title)[0];
  nodes(render(), item => item.type === "Pressable" && item.props.accessibilityLabel === "Delete account")[0].props.onPress();
  assert.match(JSON.stringify(nodes(render(), item => item.type === "AccountModal")[0]), /cannot be undone/);
  assert.equal(button("Continue").props.disabled, true);
  nodes(render(), item => item.type === "Field" && item.props.label === "Current password")[0].props.onChangeText("test-password");
  button("Continue").props.onPress();
  assert.deepEqual(requests, []);
  button("Delete account permanently").props.onPress();
  await tick();
  assert.deepEqual(requests, [["/auth/delete-account", "driver-token", "POST", { currentPassword: "test-password" }]]);
  assert.equal(deleted, 1); assert.deepEqual(alerts, ["Account deleted"]);
  assert.equal(nodes(render(), item => item.type === "AccountModal").length, 0);
});

function mountHistory(history) {
  const state = hooks();
  const { HistoryScreen } = compile("../../src/HistoryScreen.tsx", { react: state.react, "react/jsx-runtime": jsx, "react-native": native, "../../shared/history": historyData, "./i18n": i18n, "./ui": ui, "./DateField": { DateField: "DateField" },
    "../../shared/history-query": compile("../../../shared/history-query.ts"), "./use-history-page": { useHistoryPage: (_token, filters, page, bucket) => ({ data: historyPageFixture(history, historyData, filters, page, bucket), reload: async () => {} }) } });
  return () => { state.reset(); return HistoryScreen({ token: "driver-token", language: "en" }); };
}
const charges = Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, stationId: i % 2 ? "A" : "B", stationName: `Station ${i % 2 ? "A" : "B"}`, endedAt: "2026-10-07T12:00:00Z", startedAt: "2026-10-07T11:00:00Z", energyKWh: 12, totalCost: 4, currency: "EUR", unitPriceSnapshot: .35 }));
const activity = tree => nodes(tree, item => item.type === "Pressable" && item.props.accessibilityState?.expanded !== undefined && item.props.accessibilityLabel !== "History filters");
test("native history limits activities to eight and station filters also update activities", () => {
  const render = mountHistory(charges); let tree = render(); assert.equal(activity(tree).length, 8);
  const next = nodes(tree, item => item.type === "Button" && item.props.title === "Next →")[0]; next.props.onPress(); tree = render(); assert.equal(activity(tree).length, 4);
  nodes(tree, item => item.props.accessibilityLabel === "History filters")[0].props.onPress(); tree = render();
  const station = nodes(tree, item => item.type === "ChoiceField" && item.props.label === "Station")[0]; station.props.onChange("A"); tree = render(); assert.equal(activity(tree).length, 6);
  assert.ok(activity(tree).every(item => JSON.stringify(item).includes("Station A")));
});
test("native history bar selection filters activities and selecting an empty day shows none", () => {
  const render = mountHistory(charges); let tree = render();
  const empty = nodes(tree, item => item.type === "Pressable" && item.props.accessibilityLabel?.includes("0 kWh, 0 Charges"))[0];
  assert.ok(empty); empty.props.onPress(); tree = render(); assert.equal(activity(tree).length, 0);
  nodes(tree, item => item.type === "Button" && item.props.title === "Show the whole period")[0].props.onPress(); tree = render(); assert.equal(activity(tree).length, 8);
});

test("Android date picker commits a chosen day and dismissing it leaves the filter unchanged", () => {
  const state = hooks(), changes = [];
  const { DateField } = compile("../../src/DateField.tsx", { react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Platform: { OS: "android" }, Modal: "Modal" }, "@react-native-community/datetimepicker": { default: "DateTimePicker" }, "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) }, "../../shared/history": historyData, "./calendar-date": compile("../../src/calendar-date.ts"), "./ui": ui });
  const render = () => { state.reset(); return DateField({ label: "From", value: "2026-10-01", language: "en", onChange: day => changes.push(day) }); };
  let tree = render(); nodes(tree, item => item.type === "Pressable")[0].props.onPress(); tree = render();
  nodes(tree, item => item.type === "DateTimePicker")[0].props.onChange({ type: "dismissed" }, new Date(2026, 9, 7));
  assert.deepEqual(changes, []);
  tree = render(); nodes(tree, item => item.type === "Pressable")[0].props.onPress(); tree = render();
  nodes(tree, item => item.type === "DateTimePicker")[0].props.onChange({ type: "set" }, new Date(2026, 9, 7)); assert.deepEqual(changes, ["2026-10-07"]);
});
test("iOS date picker changes a draft and commits only on Choose", () => {
  const state = hooks(), changes = [];
  const { DateField } = compile("../../src/DateField.tsx", { react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Platform: { OS: "ios" }, Modal: "Modal" }, "@react-native-community/datetimepicker": { default: "DateTimePicker" }, "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 34 }) }, "../../shared/history": historyData, "./calendar-date": compile("../../src/calendar-date.ts"), "./ui": ui });
  const render = () => { state.reset(); return DateField({ label: "Until", value: "2026-10-01", language: "en", onChange: day => changes.push(day) }); };
  let tree = render(); nodes(tree, item => item.type === "Pressable")[0].props.onPress(); tree = render();
  nodes(tree, item => item.type === "DateTimePicker")[0].props.onChange({ type: "set" }, new Date(2026, 9, 8)); assert.deepEqual(changes, []);
  tree = render(); nodes(tree, item => item.type === "Button" && item.props.title === "Choose")[0].props.onPress(); assert.deepEqual(changes, ["2026-10-08"]);
});

test("two profile saves use successive server versions and retain the hidden battery capacity", async () => {
  const state = hooks(), payloads = [];
  let user = { id: "driver", email: "driver@example.com", firstName: "Arta", lastName: "Deda", phone: "+355691234567", version: 1, batteryCapacityKWh: 77.5 };
  const { ProfileScreen } = compile("../../src/ProfileScreen.tsx", { react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Modal: "Modal" }, "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView" }, "./i18n": i18n, "./ui": ui, "./account-inputs": compile("../../src/account-inputs.ts"), "./api": { request: async (_path, _token, _method, payload) => { payloads.push(payload); return { ...user, ...payload, version: payload.version + 1 }; } } });
  const render = () => { state.reset(); return ProfileScreen({ user, token: "driver-token", language: "en", section: "profile", onUpdate: value => { user = value; }, onClose() {} }); };
  const button = title => nodes(render(), item => item.type === "Button" && item.props.title === title)[0];
  for (const phone of ["+355691111111", "+355692222222"]) {
    button("Edit").props.onPress();
    nodes(render(), item => item.type === "Field" && item.props.label === "Phone")[0].props.onChangeText(phone);
    button("Save changes").props.onPress(); await tick();
  }
  assert.deepEqual(payloads.map(item => item.version), [1, 2]); assert.deepEqual(payloads.map(item => item.batteryCapacityKWh), [77.5, 77.5]); assert.equal(user.version, 3);
});
test("registration checks confirmation and privacy acceptance before health/API and coalesces repeated submit taps", async t => {
  const previous = process.env.EXPO_PUBLIC_PRIVACY_URL;
  process.env.EXPO_PUBLIC_PRIVACY_URL = "https://client-evcharging.al/privacy";
  t.after(() => { if (previous === undefined) delete process.env.EXPO_PUBLIC_PRIVACY_URL; else process.env.EXPO_PUBLIC_PRIVACY_URL = previous; });
  const state = hooks(), requests = [], authenticated = []; let health = 0;
  const privacy = compile("../../src/PrivacyLinks.tsx", { react: state.react, "react/jsx-runtime": jsx, "react-native": { ...native, Linking: { openURL: async () => {} } }, "./ui": ui });
  const { AuthScreen } = compile("../../src/AuthScreen.tsx", { react: state.react, "react/jsx-runtime": jsx, "react-native": native, "./PrivacyLinks": privacy, "./i18n": i18n, "./ui": { ...ui, Brand: "Brand" }, "./wait-for-api": { waitForMobileApi: async () => { health++; return true; } }, "./api": { request: async (...args) => { requests.push(args); return { accessToken: "driver-token" }; } } });
  const render = () => { state.reset(); return AuthScreen({ language: "en", setLanguage() {}, onAuthenticated: async result => authenticated.push(result) }); };
  const submit = () => nodes(render(), item => item.type === "Button" && item.props.title === "Create account")[0];
  let tree = render(); nodes(tree, item => item.props.accessibilityRole === "tab" && item.props.accessibilityLabel === "Register")[0].props.onPress(); tree = render();
  for (const [label, value] of [["First name", "Arta"], ["Last name", "Deda"], ["Email", " arta@example.com "], ["Phone", "+355691234567"], ["Password", "my-long-password"], ["Confirm password", "different"]]) nodes(tree, item => item.type === "Field" && item.props.label === label)[0].props.onChangeText(value);
  submit().props.onPress(); await tick(); assert.equal(health, 0); assert.equal(requests.length, 0);
  nodes(render(), item => item.type === "Field" && item.props.label === "Confirm password")[0].props.onChangeText("my-long-password");
  submit().props.onPress(); await tick(); assert.equal(health, 0); assert.equal(requests.length, 0);
  assert.ok(nodes(render(), item => item.type === "Notice").some(item => item.props.text === "Accept the privacy policy to create your account."));
  const checkbox = nodes(render(), item => item.props.accessibilityRole === "checkbox")[0];
  assert.equal(checkbox.props.accessibilityState.checked, false); checkbox.props.onPress();
  assert.equal(nodes(render(), item => item.props.accessibilityRole === "checkbox")[0].props.accessibilityState.checked, true);
  const button = submit(); button.props.onPress(); button.props.onPress(); await tick();
  assert.equal(health, 1); assert.equal(requests.length, 1); assert.equal(authenticated.length, 1);
  assert.equal(requests[0][0], "/auth/register"); assert.equal(requests[0][3].email, "arta@example.com"); assert.equal(requests[0][3].confirmation, undefined);
  assert.equal(requests[0][3].privacyPolicyVersion, "47ab986");
});

test("authentication fields chain Next and Done without a local keyboard workaround", async () => {
  const state = hooks(), requests = [], focused = [];
  const { AuthScreen } = compile("../../src/AuthScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": native,
    "./PrivacyLinks": { PrivacyLinks: "PrivacyLinks", privacyPolicyVersion: "47ab986", usePrivacyPolicy: () => ({ url: "https://client-evcharging.al/privacy", error: "", open() {} }) },
    "./i18n": i18n, "./ui": { ...ui, Brand: "Brand" }, "./wait-for-api": { waitForMobileApi: async () => true }, "./api": { request: async (...args) => { requests.push(args); return {}; } },
  });
  const render = () => { state.reset(); return AuthScreen({ language: "en", setLanguage() {}, async onAuthenticated() {} }); };
  const field = label => nodes(render(), item => item.type === "Field" && item.props.label === label)[0];
  assert.equal(render().props.scrollRef, undefined);
  field("Email").props.inputRef({ focus: () => focused.push("email") }); field("Password").props.inputRef({ focus: () => focused.push("password") });
  field("Email").props.onChangeText("arta@example.com"); field("Password").props.onChangeText("secret");
  assert.equal(field("Email").props.returnKeyType, "next"); assert.equal(field("Password").props.returnKeyType, "done");
  assert.equal(field("Password").props.secureTextEntry, true);
  field("Email").props.onSubmitEditing(); assert.deepEqual(focused, ["password"]);
  field("Password").props.onSubmitEditing(); await tick();
  assert.deepEqual(requests.map(item => [item[0], item[3]]), [["/auth/login", { email: "arta@example.com", password: "secret" }]]);
});

test("changing the polling interval reschedules the wait without an extra request and manual or foreground refresh stay immediate", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const effects = [], pool = []; let listener, calls = 0, slot = 0;
  const { useForegroundPoll } = compile("../../src/use-foreground-poll.ts", { "./live-events": { subscribeLive: () => () => {} },
    react: { useRef: value => (pool[slot] ??= { current: value }, pool[slot++]), useEffect: run => { effects.push(run); } },
    "react-native": { AppState: { currentState: "active", addEventListener: (_, fn) => { listener = fn; return { remove() {} }; } } },
  });
  const poll = interval => { effects.length = 0; slot = 0; useForegroundPoll(async () => { calls++; }, interval, true, "a"); };
  poll(5000); const cleanup = effects[0](); await tick(); assert.equal(calls, 1);
  poll(30000); effects[1](); await tick(); assert.equal(calls, 1);
  t.mock.timers.tick(29999); await tick(); assert.equal(calls, 1);
  t.mock.timers.tick(1); await tick(); assert.equal(calls, 2);
  listener("background"); listener("active"); await tick(); assert.equal(calls, 3);
  cleanup();
});
