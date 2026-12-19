import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { compile } from "./helpers/compile.mjs";

const { workspaceOrigin, workspaceNavigation, workspaceBrowserScript, workspaceRequest } = compile("../../src/workspace-config.ts");
const origin = "https://ocppgreencharge.al";

test("the full workspace uses the configured GreenCharge site and keeps other sites outside the app view", () => {
  assert.equal(workspaceOrigin(`${origin}/account-deletion`), origin);
  assert.equal(workspaceOrigin("http://ocppgreencharge.al/account-deletion"), null);
  assert.equal(workspaceNavigation(`${origin}/dashboard/logs`, origin), "workspace");
  assert.equal(workspaceNavigation(`${origin}.somewhere.al/dashboard`, origin), "external");
  assert.equal(workspaceNavigation(`https://attacker@ocppgreencharge.al`, origin), "block");
  assert.equal(workspaceNavigation("file:///private/test.json", origin), "block");
  assert.equal(workspaceNavigation("javascript:alert(1)", origin), "block");
});

test("only the GreenCharge workspace can request bounded JSON sharing and foreground location", () => {
  const url = `${origin}/dashboard/logs`;
  const report = { type: "export", name: "greencharge-logs-123.json", content: "{}" };
  assert.deepEqual(workspaceRequest(url, origin, JSON.stringify(report)), report);
  assert.equal(workspaceRequest("https://other.al", origin, JSON.stringify(report)), null);
  assert.equal(workspaceRequest(url, origin, JSON.stringify({ ...report, name: "../greencharge-logs-123.json" })), null);
  assert.equal(workspaceRequest(url, origin, JSON.stringify({ ...report, content: " ".repeat(20_000_000) })), null);
  const location = { type: "location", id: "0".repeat(32) };
  assert.deepEqual(workspaceRequest(origin, origin, JSON.stringify(location)), location);
  assert.equal(workspaceRequest("https://other.al", origin, JSON.stringify(location)), null);
});

test("the deployed web panel can share a detached JSON download even after it revokes the URL", async () => {
  const messages = [];
  const web = {
    location: { origin },
    navigator: {},
    window: { ReactNativeWebView: { postMessage: data => messages.push(JSON.parse(data)) } },
    URL: { createObjectURL: () => `blob:${origin}/report`, revokeObjectURL() {} },
    HTMLAnchorElement: class { click() { this.defaultClicks = (this.defaultClicks ?? 0) + 1; } },
    FileReader: class { readAsText(file) { queueMicrotask(() => { this.result = file.content; this.onload(); }); } },
  };
  runInNewContext(workspaceBrowserScript(origin), web);
  runInNewContext(workspaceBrowserScript(origin), web);
  const link = new web.HTMLAnchorElement();
  link.download = "greencharge-logs-123.json";
  link.href = web.URL.createObjectURL({ type: "application/json", content: "{}" });
  link.click();
  web.URL.revokeObjectURL(link.href);
  link.click();
  await Promise.resolve();
  assert.deepEqual(messages, [{ type: "export", name: link.download, content: "{}" }]);
  assert.equal(link.defaultClicks, 1);
  const external = { ...web, location: { origin: "https://other.al" }, window: { ReactNativeWebView: web.window.ReactNativeWebView } };
  runInNewContext(workspaceBrowserScript(origin), external);
  assert.equal(external.window.greenChargeWorkspace, undefined);
});

test("the web driver's geolocation call receives the corresponding app permission result", async () => {
  const channel = new EventTarget();
  const messages = [];
  const web = {
    location: { origin }, navigator: { geolocation: {} }, crypto: globalThis.crypto,
    window: Object.assign(channel, { ReactNativeWebView: { postMessage: data => messages.push(JSON.parse(data)) } }),
    URL: {}, HTMLAnchorElement: class {}, setTimeout, clearTimeout,
  };
  runInNewContext(workspaceBrowserScript(origin), web);
  const position = new Promise((resolve, reject) => web.navigator.geolocation.getCurrentPosition(resolve, reject));
  const request = workspaceRequest(origin, origin, JSON.stringify(messages[0]));
  assert.equal(request?.type, "location");
  const coords = { latitude: 41.3275, longitude: 19.8187 };
  channel.dispatchEvent(new CustomEvent("greencharge:location", { detail: { id: request.id, point: coords } }));
  assert.deepEqual((await position).coords, coords);
});
