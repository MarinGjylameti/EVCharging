"use client";

import type { ChargingHistory, DriverLiveSnapshot, Station } from "../../../../contracts/account";
import { useLiveSnapshot } from "./use-live-snapshot";
import { driverLivePolicy, operationsMapLivePolicy } from "./live-update-policy";

export function useDriverLiveData(stations: Station[], history: ChargingHistory[], variant: "driver" | "operations" = "driver") {
  const operations = variant === "operations";
  const live = useLiveSnapshot<DriverLiveSnapshot>({
    stations, history,
  }, operations ? "/api/operations/map/live" : "/api/driver/live", undefined,
  operations ? operationsMapLivePolicy : driverLivePolicy,
  operations ? "/api/operations/map/events" : "/api/driver/events");
  return { ...live.snapshot, connected: live.connected, unavailable: live.unavailable };
}
