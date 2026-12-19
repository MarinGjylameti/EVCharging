import { storeLinks } from "../config/store-links.cjs";

export function workspaceOrigin(deletionPage: string | undefined): string | null {
  try {
    const { deletion } = storeLinks({ EXPO_PUBLIC_ACCOUNT_DELETION_URL: deletionPage });
    return deletion ? new URL(deletion).origin : null;
  } catch { return null; }
}

export function workspaceNavigation(value: string, origin: string): "workspace" | "external" | "block" {
  try {
    const url = new URL(value);
    if (url.username || url.password) return "block";
    if (url.protocol === "https:" && url.origin === origin) return "workspace";
    if (["https:", "mailto:", "tel:"].includes(url.protocol)) return "external";
  } catch { /* Malformed URLs cannot leave the workspace. */ }
  return "block";
}

const reportName = /^(greencharge-logs|charging-test)-[A-Za-z\d_-]{1,180}\.json$/;
const maxMessageLength = 20_000_000;

export function workspaceBrowserScript(origin: string) {
  return `(() => {
    const bridge = window.ReactNativeWebView;
    if (location.origin !== ${JSON.stringify(origin)} || !bridge?.postMessage || window.greenChargeWorkspace) return;
    window.greenChargeWorkspace = true;

    // Use the app's permission flow, which also accepts approximate location on Android.
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition = (success, error) => {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
      function finish(point) {
        clearTimeout(timer);
        window.removeEventListener("greencharge:location", receive);
        if (point) success({ coords: point, timestamp: Date.now() });
        else error?.({ code: 2, message: "Location unavailable" });
      }
      function receive(event) {
        if (event.detail?.id === id) finish(event.detail.point);
      }
      const timer = setTimeout(() => finish(null), 30_000);
      window.addEventListener("greencharge:location", receive);
      try { bridge.postMessage(JSON.stringify({ type: "location", id })); }
      catch { finish(null); }
    };

    const reports = new Map();
    const createUrl = URL.createObjectURL;
    const revokeUrl = URL.revokeObjectURL;
    const clickLink = HTMLAnchorElement.prototype.click;

    // The web panel generates JSON locally and may revoke its URL immediately after clicking.
    URL.createObjectURL = function (object) {
      const url = createUrl.call(this, object);
      if (object.type === "application/json") reports.set(url, object);
      return url;
    };
    URL.revokeObjectURL = function (url) {
      reports.delete(url);
      return revokeUrl.call(this, url);
    };
    HTMLAnchorElement.prototype.click = function () {
      const name = this.download;
      const report = reports.get(this.href);
      if (!report || !${reportName}.test(name)) return clickLink.call(this);
      const reader = new FileReader();
      reader.onload = () => {
        const message = JSON.stringify({ type: "export", name, content: reader.result });
        if (message.length <= ${maxMessageLength}) bridge.postMessage(message);
      };
      reader.readAsText(report);
    };
  })(); true;`;
}

type WorkspaceRequest = { type: "export"; name: string; content: string } | { type: "location"; id: string };

export function workspaceRequest(url: string, origin: string, data: string): WorkspaceRequest | null {
  if (workspaceNavigation(url, origin) !== "workspace" || data.length > maxMessageLength) return null;
  try {
    const value = JSON.parse(data);
    if (value?.type === "location" && typeof value.id === "string" && /^[a-f\d]{32}$/.test(value.id)) return value;
    if (value?.type === "export" && typeof value.name === "string" && reportName.test(value.name)
      && typeof value.content === "string") return value;
  } catch { /* Ignore malformed messages. */ }
  return null;
}
