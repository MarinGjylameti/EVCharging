import assert from "node:assert/strict";
import test from "node:test";
import { compile, hooks, jsx } from "./helpers/compile.mjs";

function harness(initialPreference, writable = true) {
  const state = hooks(), overrides = [];
  let deviceScheme = "light", stored = initialPreference, restore, writes = 0;
  const { ThemeProvider } = compile("../../src/theme.tsx", {
    react: { ...state.react, createContext: () => ({ Provider: "ThemeContext" }), useEffect: effect => { restore ??= effect; } },
    "react/jsx-runtime": jsx,
    "react-native": { View: "View", Appearance: { setColorScheme: value => overrides.push(value) }, useColorScheme: () => deviceScheme },
    "expo-secure-store": {
      getItemAsync: async () => stored,
      setItemAsync: async (_key, value) => {
        if (!writable) throw new Error("Storage unavailable");
        stored = value; writes++;
      },
    },
  });
  function render() { state.reset(); return ThemeProvider({ children: "screen" }); }
  return { render, overrides, scheme: value => { deviceScheme = value; }, stored: () => stored, writes: () => writes,
    async start() { assert.equal(render().type, "View"); restore(); await new Promise(resolve => setImmediate(resolve)); },
  };
}

test("Auto is the default and follows device changes while keeping the same screen", async () => {
  const app = harness("invalid saved value");
  app.scheme("dark");
  await app.start();
  const dark = app.render();
  assert.equal(dark.props.value.preference, "auto");
  assert.equal(dark.props.value.scheme, "dark");
  app.scheme("light");
  const light = app.render();
  assert.equal(light.props.value.scheme, "light");
  assert.equal(light.props.children, dark.props.children);
  assert.notEqual(light.props.value.colors.surface, dark.props.value.colors.surface);
  assert.deepEqual(app.overrides, ["unspecified"]);
  assert.equal(app.writes(), 0);
});

test("a saved manual theme overrides the device; returning to Auto releases the native override", async () => {
  const app = harness("light");
  app.scheme("dark");
  await app.start();
  assert.equal(app.render().props.value.scheme, "light");
  await app.render().props.value.setPreference("dark");
  app.scheme("light");
  assert.equal(app.render().props.value.scheme, "dark");
  assert.equal(app.stored(), "dark");
  await app.render().props.value.setPreference("auto");
  assert.equal(app.render().props.value.scheme, "light");
  assert.equal(app.stored(), "auto");
  assert.deepEqual(app.overrides, ["light", "dark", "unspecified"]);
  assert.equal(app.writes(), 2);
});

test("a failed save preserves the previous theme and its native override", async () => {
  const app = harness("light", false);
  await app.start();
  await assert.rejects(app.render().props.value.setPreference("dark"), /Storage unavailable/);
  assert.equal(app.render().props.value.preference, "light");
  assert.deepEqual(app.overrides, ["light"]);
});
