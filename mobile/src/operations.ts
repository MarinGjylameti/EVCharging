import { useEffect, useRef, useState } from "react";
import type { Language, Role } from "../../contracts/account";
import { ApiError, request } from "./api";
import { errorText } from "./i18n";
import { useForegroundPoll, type LiveSource } from "./use-foreground-poll";

export const sections = {
  analytics: ["Përmbledhje", "Overview"], map: ["Harta", "Map"], stations: ["Pikat dhe pajisjet", "Stations and devices"],
  locations: ["Vendndodhjet", "Locations"], prices: ["Çmimet", "Prices"], audit: ["Aktiviteti", "Activity"],
  drivers: ["Drejtuesit", "Drivers"], administrators: ["Administratorët", "Administrators"], logs: ["Regjistrat", "Logs"],
} as const;
const auditActions:Record<string,[string,string]>={
  DriverCardChanged:["Karta e drejtuesit u ndryshua","Driver card changed"],
  StationCreated:["Pika u krijua","Station created"],StationUpdated:["Pika u ndryshua","Station updated"],StationArchived:["Pika u arkivua","Station archived"],StationRestored:["Pika u riaktivizua","Station restored"],StationDeleted:["Pika u fshi","Station deleted"],
  LocationCreated:["Vendndodhja u krijua","Location created"],LocationUpdated:["Vendndodhja u ndryshua","Location updated"],LocationArchived:["Vendndodhja u arkivua","Location archived"],
  AdministratorCreated:["Administratori u krijua","Administrator created"],AdministratorUpdated:["Administratori/lejet u ndryshuan","Administrator/permissions updated"],AdministratorArchived:["Administratori u arkivua","Administrator archived"],
  ChargingStarted:["Karikimi filloi","Charging started"],ChargingCompleted:["Karikimi përfundoi","Charging completed"],ChargerConnected:["Karikuesi u lidh","Charger connected"],ChargerDisconnected:["Karikuesi u shkëput","Charger disconnected"],ChargerStatusChanged:["Gjendja e karikuesit ndryshoi","Charger status changed"],
  DeviceProvisioned:["Pajisja u regjistrua","Device registered"],DeviceCredentialsRotated:["Kredencialet u rinovuan","Credentials rotated"],DeviceAccessChanged:["Leja e pajisjes u ndryshua","Device access changed"],DeviceDriverAssigned:["Drejtuesi i pajisjes u caktua","Device Driver assigned"],DeviceIdentityChanged:["ID-ja e karikuesit u ndryshua","Charger ID changed"]
};
export function auditActionLabel(action: string, language: Language) {
  return auditActions[action]?.[language === "sq" ? 0 : 1] ?? action;
}
export type Section = keyof typeof sections;
export function allowedSections(role: Role) {
  return (Object.keys(sections) as Section[]).filter(key => role === "SUPERADMIN" ||
    role === "ADMIN" && !["drivers", "administrators", "logs"].includes(key));
}
export type OperatorProps = { token: string; language: Language; superadmin: boolean };

export function query(filters: Record<string, string | number>) {
  const entries = Object.entries(filters).filter(([, value]) => value !== "");
  return entries.length ? "?" + entries.map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&") : "";
}

export function operationError(error: unknown, language: Language) {
  const code = error instanceof Error ? error.message : "";
  const errors: Record<string, [string,string]> = {
    access_denied: ["Nuk ke leje për këtë veprim.", "Access denied."],
    station_busy: ["Përfundo karikimin aktiv më parë.", "End the active session first."],
    card_in_use: ["Karta është caktuar tashmë.", "Card already assigned."],
    invalid_card_input: ["Kontrollo kodin e kartës.", "Check the card code."],
    invalid_assignments: ["Zgjidh vetëm pika dhe vende aktive.", "Select only active stations and locations."],
    location_has_stations: ["Zhvendos pikat aktive më parë.", "Move active stations first."],
    station_code_taken: ["Ky kod përdoret tashmë.", "This station code is taken."],
    device_already_provisioned: ["Pajisja është regjistruar tashmë.", "Device already registered."],
    version_conflict: ["Të dhënat kanë ndryshuar. Rihap formularin.", "Data changed. Reopen the form."],
  };
  return errors[code]?.[language === "sq" ? 0 : 1] ?? errorText(error, language);
}

// Mirrors the web operations streams: only administrative resources are invalidated,
// and live metering refreshes only the screens that show it.
export function liveSource(token: string, path: string): LiveSource | undefined {
  if (path.startsWith("/admin/map/")) return { channel: "map", token };
  if (!path.startsWith("/admin/") || path.startsWith("/admin/logs")) return undefined;
  const measurements = path.startsWith("/admin/sessions") || path.includes("/charging");
  const station = /^\/admin\/stations\/([0-9a-f-]+)\//i.exec(path)?.[1]?.toLowerCase();
  return { channel: "operations", token, accept: hint => !hint?.telemetryOnly && hint?.eventType !== "DeviceCommandChanged"
    && (measurements || hint?.eventType !== "SessionMeasured")
    && (!station || !hint?.stationId || hint.stationId.toLowerCase() === station) };
}

// A new query must never display results from another filter, identity or page.
export function useResource<T>(token: string, path: string, language: Language, interval = 15000, enabled = true) {
  const key = token + ":" + path;
  const revision = useRef(0);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => () => { revision.current++; }, [key]);
  async function reload(signal?: AbortSignal) {
    const attempt = ++revision.current;
    try {
      const data = await request<T>(path, token, "GET", undefined, signal);
      if (!signal?.aborted && attempt === revision.current) setResult({ key, data });
    } catch (error) {
      if (!signal?.aborted && attempt === revision.current) {
        const revoked = error instanceof ApiError && [401, 403, 404].includes(error.status);
        setResult(old => ({
          key, data: !revoked && old?.key === key ? old.data : undefined,
          error: operationError(error, language),
        }));
      }
    }
  }
  useForegroundPoll(reload, interval, enabled, key, liveSource(token, path));
  const current = enabled && result?.key === key ? result : undefined;
  return { data: current?.data, error: current?.error, reload };
}
