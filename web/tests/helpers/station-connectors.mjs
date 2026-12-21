import * as availability from "../../../shared/availability.ts";
import { loadTypescript } from "./load-typescript.mjs";

export const stationConnectors = loadTypescript(new URL("../../src/features/stations/station-connectors.tsx", import.meta.url), {
  "@/lib/availability": availability,
});
