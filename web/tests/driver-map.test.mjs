import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as availability from "../../shared/availability.ts";
import * as mapDirections from "../../shared/map-directions.ts";
import * as mapGeometry from "../../shared/map-geometry.ts";
import { loadTypescript } from "./helpers/load-typescript.mjs";
import { stationConnectors } from "./helpers/station-connectors.mjs";

const compile = (path, dependencies) => loadTypescript(new URL(path, import.meta.url), dependencies);
const { DriverMap } = compile("../src/features/driver/driver-map.tsx", {
  "./use-driver-live-data": { useDriverLiveData: (stations, history) => ({ stations, history, connected: true, unavailable: false }) },
  "./charging-fault": compile("../src/features/driver/charging-fault.tsx"),
  "./station-availability": compile("../src/features/driver/station-availability.tsx", { "@/lib/availability": availability }),
  "../stations/station-connectors": stationConnectors,
  "@/lib/albanian-cities": compile("../src/lib/albanian-cities.ts"),
  "@/lib/availability": availability,
  "@/lib/map-directions": mapDirections,
  "@/lib/map-geometry": mapGeometry,
});

const station = {
  id: "cc1f0c57-6a1b-40ff-93dc-8f12c302060e",
  name: "Green Charge",
  city: "Durrës",
  address: "Rr. Egnatia",
  code: "CP-01",
  latitude: 41.31,
  longitude: 19.45,
  status: "Available",
  connectorCount: 2,
  connectorType: "CCS2",
  powerKW: 50,
  pricePerKWh: 0.5,
  isDemo: false,
};

function renderPoint(point) {
  return renderToStaticMarkup(createElement(DriverMap, {
    stations: [point], history: [], language: "sq", firstName: "Driver",
  }));
}

test("a real station links to charging details even without live device status", () => {
  for (const statusSource of ["Manual", undefined, "Device"]) {
    const html = renderPoint({ ...station, statusSource });
    assert.ok(html.includes(`href="/driver/stations/${station.id}"`), `statusSource = ${statusSource}`);
    assert.match(html, /Skano QR-në e lidhësit në aplikacionin Android/);
  }
});

test("the map labels partial availability and links to the exact physical connector in numerical order", () => {
  const connectors = [{ number: 2, status: "Charging" }, { number: 1, status: "Available" }];
  const html = renderPoint({ ...station, connectors });
  assert.match(html, /aria-label="Green Charge, 1\/2 të lirë"/);
  assert.match(html, /class="connector-count"[^>]*>1\/2</);
  assert.match(html, /\?connector=1"[^>]*><strong>Lidhësi 1<\/strong>.*?status-available[^>]*><\/i>I lirë<\/span>/);
  assert.match(html, /\?connector=2"[^>]*><strong>Lidhësi 2<\/strong>.*?status-charging[^>]*><\/i>Në karikim<\/span>/);
  assert.ok(html.indexOf("?connector=1") < html.indexOf("?connector=2"));
  assert.ok(!html.includes(`href="/driver/stations/${station.id}"`));
  const restricted = renderPoint({ ...station, connectors, status: "Maintenance" });
  assert.doesNotMatch(restricted, /1\/2 të lirë/);
  assert.match(restricted, /<strong>Lidhësi 1<\/strong><span><i[^>]*><\/i>Në mirëmbajtje<\/span>/);
});

test("the operations map shows live connector status without driver-only charging links or history", () => {
  const connectors = [{ number: 1, status: "Charging" }, { number: 2, status: "Available" }];
  const render = point => renderToStaticMarkup(createElement(DriverMap, {
    stations: [point], history: [], language: "sq", firstName: "Admin", variant: "operations",
  }));
  const html = render({ ...station, connectors });
  assert.match(html, /<strong>Lidhësi 1<\/strong><span><i[^>]*status-charging[^>]*><\/i>Në karikim<\/span>/);
  assert.match(html, /TË ZËNA \/ NË KARIKIM<\/span><strong>1</);
  assert.match(html, /href="\/dashboard\/stations"/);
  assert.doesNotMatch(html, /\/driver\//);
  assert.match(html, new RegExp(`href="/dashboard/map/stations/${station.id}\\?connector=2"`));
  const single = render({ ...station });
  assert.doesNotMatch(single, /Hap pikën e karikimit|Skano QR-në/);
  assert.match(single, new RegExp(`href="/dashboard/map/stations/${station.id}"[^>]*>Shiko karikuesin`));
});

test("only telemetry-backed demo points link to charging details and demo points omit real charging instructions", () => {
  const staticDemo = renderPoint({ ...station, isDemo: true, statusSource: "Demo" });
  const connectedDemo = renderPoint({ ...station, isDemo: true, statusSource: "Device" });
  assert.doesNotMatch(staticDemo, /Hap pikën e karikimit/);
  assert.match(connectedDemo, /Hap pikën e karikimit/);
  assert.doesNotMatch(connectedDemo, /Skano QR-në e lidhësit/);
});
