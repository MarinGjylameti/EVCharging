import test from "node:test";
import assert from "node:assert/strict";
import { compile, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";

const tick = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const ui = mockUI(Object.fromEntries(["Brand", "Button", "Card", "Field", "Icon", "Notice", "Screen", "Sheet"].map(name => [name, name])));
const i18n = compile("../../src/i18n.ts");
const accountInputs = compile("../../src/account-inputs.ts");
const native = { Pressable: "Pressable", Text: "Text", View: "View", Switch: "Switch", Modal: "Modal", Platform: { OS: "ios" }, StyleSheet: { create: styles => styles } };
const policyUrl = "https://client-evcharging.al/privacy";
const field = (tree, label) => nodes(tree, item => item.type === "Field" && item.props.label === label)[0];
const button = (tree, title) => nodes(tree, item => item.type === "Button" && item.props.title === title)[0];
const notices = tree => nodes(tree, item => item.type === "Notice").map(item => item.props.text).filter(Boolean);

function mountAuth({ url = policyUrl, waitForApi = async () => true, effects } = {}) {
  const state = hooks(), requests = [], authenticated = [], opened = [];
  let health = 0;
  const { AuthScreen } = compile("../../src/AuthScreen.tsx", {
    react: effects ? { ...state.react, useEffect: run => effects.push(run) } : state.react, "react/jsx-runtime": jsx, "react-native": native,
    "./PrivacyLinks": { PrivacyLinks: "PrivacyLinks", privacyPolicyVersion: "47ab986", usePrivacyPolicy: () => ({ url, error: "", open: async () => { opened.push(url); } }) },
    "./i18n": i18n, "./ui": ui, "./wait-for-api": { waitForMobileApi: (...args) => { health++; return waitForApi(...args); } },
    "./api": { request: async (...args) => { requests.push(args); return { accessToken: "token", user: { role: "ADMIN" } }; } },
  });
  const render = () => { state.reset(); return AuthScreen({ language: "en", setLanguage() {}, onAuthenticated: async result => { authenticated.push(result); } }); };
  const fill = values => { for (const [label, value] of Object.entries(values)) field(render(), label).props.onChangeText(value); };
  const tab = label => nodes(render(), item => item.props.accessibilityRole === "tab" && item.props.accessibilityLabel === label)[0].props.onPress();
  return { render, fill, tab, requests, authenticated, opened, health: () => health };
}
const registration = { "First name": "Arta", "Last name": "Deda", Email: "arta@example.com", Phone: "+355691234567", Password: "my-long-password", "Confirm password": "my-long-password" };

test("sign in needs no privacy checkbox, sends no policy version and passes every role through unchanged", async () => {
  const auth = mountAuth();
  assert.equal(nodes(auth.render(), item => item.props.accessibilityRole === "checkbox").length, 0);
  assert.equal(nodes(auth.render(), item => item.type === "PrivacyLinks")[0].props.subtle, true);
  assert.doesNotMatch(JSON.stringify(auth.render()), /workspace/i);
  auth.fill({ Email: " arta@example.com ", Password: "secret" });
  button(auth.render(), "Sign in").props.onPress(); await tick();
  assert.deepEqual(auth.requests.map(item => [item[0], item[3]]), [["/auth/login", { email: "arta@example.com", password: "secret" }]]);
  assert.deepEqual(auth.authenticated, [{ accessToken: "token", user: { role: "ADMIN" } }]);
});

test("registration is blocked with clear feedback while the privacy policy is unavailable", async () => {
  const auth = mountAuth({ url: "" });
  auth.tab("Register"); auth.fill(registration);
  const checkbox = nodes(auth.render(), item => item.props.accessibilityRole === "checkbox")[0];
  assert.equal(checkbox.props.disabled, true); assert.equal(checkbox.props.accessibilityState.checked, false);
  assert.equal(nodes(auth.render(), item => item.props.accessibilityRole === "link").length, 0);
  button(auth.render(), "Create account").props.onPress(); await tick();
  assert.equal(auth.health(), 0); assert.equal(auth.requests.length, 0);
  assert.ok(notices(auth.render()).includes("The privacy policy is unavailable, so registration cannot continue right now."));
});

test("opening the policy and switching modes keep entered details while passwords are cleared", () => {
  const auth = mountAuth();
  auth.tab("Register"); auth.fill(registration);
  nodes(auth.render(), item => item.props.accessibilityRole === "checkbox")[0].props.onPress();
  nodes(auth.render(), item => item.props.accessibilityRole === "link")[0].props.onPress();
  assert.deepEqual(auth.opened, [policyUrl]);
  assert.deepEqual(Object.keys(registration).map(label => field(auth.render(), label).props.value), Object.values(registration));
  assert.equal(nodes(auth.render(), item => item.props.accessibilityRole === "checkbox")[0].props.accessibilityState.checked, true);
  auth.tab("Sign in"); auth.tab("Register");
  const tree = auth.render();
  assert.deepEqual(["First name", "Last name", "Email", "Phone"].map(label => field(tree, label).props.value), ["Arta", "Deda", "arta@example.com", "+355691234567"]);
  assert.deepEqual(["Password", "Confirm password"].map(label => field(tree, label).props.value), ["", ""]);
  assert.equal(nodes(tree, item => item.props.accessibilityRole === "checkbox")[0].props.accessibilityState.checked, false);
});

test("leaving the auth screen cancels a pending sign in without authenticating or showing an error", async () => {
  const effects = []; let release;
  const auth = mountAuth({ effects, waitForApi: signal => new Promise(resolve => { release = () => resolve(!signal.aborted); }) });
  auth.fill({ Email: "arta@example.com", Password: "secret" });
  button(auth.render(), "Sign in").props.onPress(); await tick();
  effects.map(run => run()).forEach(cleanup => cleanup?.());
  release(); await tick();
  assert.equal(auth.requests.length, 0); assert.equal(auth.authenticated.length, 0); assert.deepEqual(notices(auth.render()), []);
});

const driver = { id: "driver", email: "driver@example.com", firstName: "Arta", lastName: "Deda", phone: "+355691234567", role: "DRIVER", language: "en", pushEnabled: false, version: 1, vehicleMake: "Tesla", vehicleModel: "Model 3", batteryType: "", batteryCapacityKWh: 77.5 };
function mountProfile({ user = driver, section = "profile", handler = async (_path, _token, _method, payload) => ({ ...user, ...payload, version: payload.version + 1 }) } = {}) {
  const state = hooks(), requests = [], closed = [];
  let current = user;
  const profile = compile("../../src/ProfileScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx, "react-native": native,
    "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView" },
    "./i18n": i18n, "./ui": ui, "./account-inputs": accountInputs,
    "./api": { request: async (...args) => { requests.push(args); return handler(...args); } },
  });
  const render = next => { if (next) current = next; state.reset(); return profile.ProfileScreen({ user: current, token: "driver-token", language: "en", section, onUpdate: value => { current = value; }, onClose: () => closed.push(true) }); };
  return { render, requests, closed, user: () => current };
}

test("profile edits survive polling updates and closing asks before discarding them", () => {
  const profile = mountProfile();
  assert.equal(field(profile.render(), "First name"), undefined);
  button(profile.render(), "Edit").props.onPress();
  assert.equal(button(profile.render(), "Save changes").props.disabled, true);
  field(profile.render(), "First name").props.onChangeText("Ana");
  const polled = profile.render({ ...driver, lastName: "Server", version: 5 });
  assert.equal(field(polled, "First name").props.value, "Ana"); assert.equal(field(polled, "Last name").props.value, "Deda");
  profile.render().props.onClose();
  assert.equal(profile.closed.length, 0); assert.match(JSON.stringify(profile.render()), /Discard unsaved changes\?/);
  button(profile.render(), "Keep editing").props.onPress();
  assert.equal(field(profile.render(), "First name").props.value, "Ana");
  button(profile.render(), "Cancel").props.onPress();
  button(profile.render(), "Discard changes").props.onPress();
  assert.equal(profile.closed.length, 0); assert.equal(field(profile.render(), "First name"), undefined);
  button(profile.render(), "Edit").props.onPress(); field(profile.render(), "First name").props.onChangeText("Ana");
  profile.render().props.onClose(); button(profile.render(), "Discard changes").props.onPress();
  assert.equal(profile.closed.length, 1); assert.equal(profile.requests.length, 0);
});

test("a version conflict is never retried silently and reloading keeps only the driver's edits", async () => {
  let patches = 0;
  const latest = { ...driver, version: 4, vehicleMake: "BYD" };
  const profile = mountProfile({ handler: async (path, _token, method, payload) => {
    if (path === "/me") return latest;
    if (method === "PATCH" && ++patches === 1) throw new Error("version_conflict");
    return { ...latest, ...payload, version: payload.version + 1 };
  } });
  button(profile.render(), "Edit").props.onPress();
  field(profile.render(), "Phone").props.onChangeText("+355690000000");
  profile.render({ ...driver, version: 3 });
  button(profile.render(), "Save changes").props.onPress(); await tick();
  assert.deepEqual(profile.requests.map(item => [item[0], item[3]?.version]), [["/me/profile", 1]]);
  assert.ok(notices(profile.render()).includes("Your data changed. Refresh and try again."));
  button(profile.render(), "Load latest details").props.onPress(); await tick();
  assert.deepEqual(profile.requests.map(item => item[0]), ["/me/profile", "/me"]);
  assert.equal(field(profile.render(), "Phone").props.value, "+355690000000");
  button(profile.render(), "Save changes").props.onPress(); await tick();
  const payload = profile.requests.at(-1)[3];
  assert.equal(payload.version, 4); assert.equal(payload.vehicleMake, "BYD"); assert.equal(payload.phone, "+355690000000"); assert.equal(payload.batteryCapacityKWh, 77.5);
});

test("invalid vehicle values and repeated save taps never send invalid or duplicate writes", async () => {
  const profile = mountProfile({ section: "vehicle" });
  assert.match(JSON.stringify(profile.render()), /77\.5 kWh/);
  button(profile.render(), "Edit").props.onPress();
  const capacity = field(profile.render(), "Battery capacity (kWh)");
  assert.equal(capacity.props.keyboardType, "decimal-pad"); assert.equal(capacity.props.maxLength, 12);
  capacity.props.onChangeText("abc");
  assert.equal(button(profile.render(), "Save changes").props.disabled, true);
  button(profile.render(), "Save changes").props.onPress(); await tick();
  assert.equal(profile.requests.length, 0);
  assert.ok(notices(profile.render()).includes("Enter a capacity above 0 and up to 1000 kWh, or leave it blank."));
  field(profile.render(), "Battery capacity (kWh)").props.onChangeText("80,5");
  const save = button(profile.render(), "Save changes"); save.props.onPress(); save.props.onPress(); await tick();
  assert.equal(profile.requests.length, 1); assert.equal(profile.requests[0][3].batteryCapacityKWh, 80.5);
  assert.equal(profile.requests[0][3].firstName, "Arta");
  assert.ok(notices(profile.render()).includes("Changes saved.")); assert.ok(button(profile.render(), "Edit"));
});

function mountSettings({ user = driver, handler = async () => ({}), os = "ios" } = {}) {
  const state = hooks(), requests = [], events = [];
  let effect, failSave = false;
  const { SettingsScreen } = compile("../../src/SettingsScreen.tsx", {
    react: { ...state.react, useEffect: run => { effect = run; } }, "react/jsx-runtime": jsx,
    "react-native": { ...native, Platform: { OS: os }, Alert: { alert: title => events.push(["alert", title]) }, Linking: {} },
    "./ui": ui, "./i18n": i18n, "./push": { pushAvailable: false },
    "./PrivacyLinks": { usePrivacyPolicy: () => ({ url: policyUrl, error: "", open: async () => { events.push(["policy"]); } }) },
    "./map-preference": { readMapProvider: async () => "apple", saveMapProvider: async value => {
      if (failSave) throw Error("storage"); events.push(["map", value]);
    } }, "./ProfileScreen": { ProfileScreen: "ProfileScreen", AccountModal: "AccountModal" },
    "./api": { request: async (...args) => { requests.push(args); return handler(...args); } },
  });
  const refresh = async () => {};
  const render = () => { state.reset(); return SettingsScreen({ user, token: "driver-token", refresh, onBack() {}, onUpdate() {},
    onLogout: async () => { events.push(["logout"]); }, onExpired: async () => { events.push(["expired"]); }, onDeleted: async () => { events.push(["deleted"]); } }); };
  const row = label => nodes(render(), item => item.type === "Pressable" && item.props.accessibilityLabel?.split(",")[0] === label)[0];
  return { render, row, requests, events, refresh, load: () => { render(); return effect(); }, failSave: () => { failSave = true; } };
}

test("the account overview shows driver-only rows by role and keeps logout and pull-to-refresh", async () => {
  const admin = mountSettings({ user: { ...driver, role: "ADMIN" } });
  const tree = admin.render();
  assert.equal(admin.row("My vehicle"), undefined); assert.equal(admin.row("Delete account"), undefined);
  assert.ok(admin.row("Change password")); assert.equal(admin.row("Privacy policy").props.accessibilityRole, "link");
  admin.row("My profile").props.onPress();
  assert.equal(nodes(admin.render(), item => item.type === "ProfileScreen")[0].props.section, "profile");
  assert.match(JSON.stringify(tree), /Administrator/); assert.equal(nodes(tree, item => item.type === "Text" && item.props.children === "AD").length, 1);
  assert.equal(button(tree, "Refresh"), undefined); assert.doesNotMatch(JSON.stringify(tree), /workspace/i);
  assert.equal(tree.props.refresh, admin.refresh);
  admin.row("Log out").props.onPress(); await tick();
  admin.row("Privacy policy").props.onPress(); await tick();
  assert.deepEqual(admin.events, [["logout"], ["policy"]]);
  const account = mountSettings();
  assert.equal(account.row("My vehicle").props.accessibilityLabel, "My vehicle, Tesla Model 3 · 77.5 kWh"); assert.ok(account.row("Delete account"));
  account.row("My vehicle").props.onPress();
  assert.equal(nodes(account.render(), item => item.type === "ProfileScreen")[0].props.section, "vehicle");
});

test("navigation opens the saved choice on both platforms and keeps it when a save fails", async () => {
  for (const [os, apple] of [["ios", "Apple Maps"], ["android", "Apple Maps (web)"]]) {
    const account = mountSettings({ os });
    const cleanup = account.load(); await tick();
    assert.equal(account.row("Navigation").props.accessibilityLabel, `Navigation, ${apple}`);
    const radios = () => nodes(account.render(), n => n.props.accessibilityRole === "radio").map(n => n.props);
    assert.deepEqual(radios(), []);
    account.row("Navigation").props.onPress();
    assert.equal(radios().find(option => option.accessibilityLabel === apple).accessibilityState.checked, true);
    radios().find(option => option.accessibilityLabel === "Google Maps").onPress(); await tick();
    assert.equal(account.row("Navigation").props.accessibilityLabel, "Navigation, Google Maps");
    assert.deepEqual(account.events, [["map", "google"]]);
    assert.deepEqual(radios(), []);
    account.row("Navigation").props.onPress();
    account.failSave();
    radios().find(option => option.accessibilityLabel === apple).onPress(); await tick();
    assert.equal(radios().find(option => option.accessibilityLabel === "Google Maps").accessibilityState.checked, true);
    assert.ok(notices(account.render()).length);
    cleanup();
  }
});

test("password changes validate in a protected modal and closing it clears every secret", async () => {
  const account = mountSettings();
  account.row("Change password").props.onPress();
  const labels = ["Current password", "New password", "Confirm password"];
  labels.forEach((label, index) => field(account.render(), label).props.onChangeText(index ? "new-long-password" : "old-password"));
  assert.ok(labels.every(label => field(account.render(), label).props.secureTextEntry));
  nodes(account.render(), item => item.type === "AccountModal")[0].props.onClose();
  assert.equal(nodes(account.render(), item => item.type === "AccountModal").length, 0);
  account.row("Change password").props.onPress();
  assert.deepEqual(labels.map(label => field(account.render(), label).props.value), ["", "", ""]);
  field(account.render(), "Current password").props.onChangeText("old-password");
  field(account.render(), "New password").props.onChangeText("new-long-password");
  field(account.render(), "Confirm password").props.onChangeText("different-password");
  button(account.render(), "Change password").props.onPress(); await tick();
  assert.equal(account.requests.length, 0); assert.ok(notices(account.render()).includes("Passwords do not match."));
  field(account.render(), "Confirm password").props.onChangeText("new-long-password");
  button(account.render(), "Change password").props.onPress(); await tick();
  assert.deepEqual(account.requests, [["/auth/password", "driver-token", "POST", { currentPassword: "old-password", newPassword: "new-long-password" }]]);
  assert.deepEqual(account.events, [["expired"]]);
});

test("account deletion can be cancelled and a rejected password keeps the account", async () => {
  const account = mountSettings({ handler: async () => { throw new Error("incorrect_password"); } });
  account.row("Delete account").props.onPress();
  field(account.render(), "Current password").props.onChangeText("wrong-password");
  button(account.render(), "Continue").props.onPress();
  button(account.render(), "Cancel").props.onPress();
  assert.equal(nodes(account.render(), item => item.type === "AccountModal").length, 0); assert.equal(account.requests.length, 0);
  account.row("Delete account").props.onPress();
  assert.equal(field(account.render(), "Current password").props.value, "");
  field(account.render(), "Current password").props.onChangeText("wrong-password");
  button(account.render(), "Continue").props.onPress();
  button(account.render(), "Delete account permanently").props.onPress(); await tick();
  assert.equal(account.requests.length, 1); assert.deepEqual(account.events, []);
  assert.ok(field(account.render(), "Current password")); assert.ok(notices(account.render()).includes("Current password is incorrect."));
});
