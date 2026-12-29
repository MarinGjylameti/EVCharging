import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { compile, hooks, jsx, nodes } from "./helpers/compile.mjs";
const require = createRequire(import.meta.url);
const { storeLinks } = require("../config/store-links.cjs");
const { buildEnvironment } = require("../config/build-environment.cjs");
const pages = { EXPO_PUBLIC_PRIVACY_URL: "https://client-evcharging.al/privacy", EXPO_PUBLIC_ACCOUNT_DELETION_URL: "https://client-evcharging.al/delete-account" };
const setup = { EAS_BUILD_PROFILE: "production", EXPO_PUBLIC_API_BASE_URL: "https://api.example.com", EXPO_PUBLIC_EAS_PROJECT_ID: "11111111-2222-3333-4444-555555555555" };

test("production requires both client pages while internal preview remains available for hardware testing", () => {
  assert.throws(() => buildEnvironment(setup), /PRIVACY_URL/);
  assert.throws(() => buildEnvironment({ ...setup, EXPO_PUBLIC_PRIVACY_URL: pages.EXPO_PUBLIC_PRIVACY_URL }), /ACCOUNT_DELETION_URL/);
  assert.equal(buildEnvironment({ ...setup, ...pages }).profile, "production");
  assert.equal(buildEnvironment({ ...setup, EAS_BUILD_PROFILE: "preview" }).profile, "preview");
});

test("store links reject insecure URLs, secrets, private addresses and placeholders", () => {
  for (const url of ["http://client-evcharging.al/privacy", "https://user:secret@client-evcharging.al", "https://client-evcharging.al/privacy?token=secret", "javascript:alert(1)", "https://localhost/privacy", "https://127.0.0.1/privacy", "https://10.0.0.1/privacy", "https://192.168.1.1/privacy", "https://[::1]/privacy", "https://example.com/privacy", "https://client.test/privacy"]) {
    assert.throws(() => storeLinks({ ...pages, EXPO_PUBLIC_PRIVACY_URL: url }, true), undefined, url);
  }
  assert.deepEqual(storeLinks({}, false), { privacy: "", deletion: "" });
});

test("only the UI preview disables push and it still validates HTTPS and project identity", () => {
  const { EXPO_PUBLIC_EAS_PROJECT_ID: id, ...env } = setup;
  const preview = { ...env, EAS_BUILD_PROFILE: "preview-ui" };
  assert.equal(buildEnvironment(preview, id).pushEnabled, false);
  assert.equal(buildEnvironment({ ...env, ...pages }, id).pushEnabled, true);
  assert.equal(buildEnvironment({ ...env, EAS_BUILD_PROFILE: "preview" }, id).pushEnabled, true);
  assert.throws(() => buildEnvironment(preview), /project ID/);
  assert.throws(() => buildEnvironment({ ...preview, EXPO_PUBLIC_API_BASE_URL: "http://localhost:5201" }, id), /HTTPS/);
  assert.throws(() => buildEnvironment({ ...preview, EXPO_PUBLIC_EAS_PROJECT_ID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }, id), /differs/);
  assert.throws(() => buildEnvironment(env, id), /PRIVACY_URL/);
});

test("the privacy policy is available before login and points to the configured public page", async t => {
  const previous = Object.fromEntries(Object.keys(pages).map(key => [key, process.env[key]]));
  Object.assign(process.env, pages);
  t.after(() => { for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  const state = hooks(), opened = [];
  const privacy = compile("../../src/PrivacyLinks.tsx", {
    react: state.react, "react/jsx-runtime": jsx,
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable", Linking: { openURL: async value => opened.push(value) } },
    "./ui": { Button: "Button", Notice: "Notice", useUI: () => ({ styles: {}, colors: {} }) },
  });
  const buttons = nodes(privacy.PrivacyLinks({ language: "en" }), n => n.type === "Button");
  assert.equal(buttons.length, 1); buttons[0].props.onPress(); await Promise.resolve();
  state.reset();
  const link = nodes(privacy.PrivacyLinks({ language: "en", subtle: true }), n => n.props?.accessibilityRole === "link");
  assert.equal(link.length, 1); link[0].props.onPress(); await Promise.resolve();
  assert.deepEqual(opened, [pages.EXPO_PUBLIC_PRIVACY_URL, pages.EXPO_PUBLIC_PRIVACY_URL]);
  for (const url of ["", "http://client-evcharging.al/privacy"]) {
    process.env.EXPO_PUBLIC_PRIVACY_URL = url; state.reset();
    assert.equal(privacy.privacyPolicyUrl(), ""); assert.equal(privacy.PrivacyLinks({ language: "en" }), null);
  }
});
