import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as availability from "../../shared/availability.ts";
import * as mapDirections from "../../shared/map-directions.ts";
import * as mapGeometry from "../../shared/map-geometry.ts";
import { loadTypescript } from "./helpers/load-typescript.mjs";

const compile = (path, dependencies) => loadTypescript(new URL(path, import.meta.url), dependencies);
const { DriverMap } = compile("../src/features/driver/driver-map.tsx", {
  "./use-driver-live-data": { useDriverLiveData: (stations, history) => ({ stations, history, connected: true, unavailable: false }) },
  "./charging-fault": compile("../src/features/driver/charging-fault.tsx"),
  "./station-availability": compile("../src/features/driver/station-availability.tsx", { "@/lib/availability": availability }),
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

test("only telemetry-backed demo points link to charging details and demo points omit real charging instructions", () => {
  const staticDemo = renderPoint({ ...station, isDemo: true, statusSource: "Demo" });
  const connectedDemo = renderPoint({ ...station, isDemo: true, statusSource: "Device" });
  assert.doesNotMatch(staticDemo, /Hap pikën e karikimit/);
  assert.match(connectedDemo, /Hap pikën e karikimit/);
  assert.doesNotMatch(connectedDemo, /Skano QR-në e lidhësit/);
});
