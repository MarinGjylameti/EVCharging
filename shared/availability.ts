import type { Language, Station } from "../contracts/account";

type Forecast = NonNullable<Station["availabilityForecast"]>;

function restricted(station: Station) {
  return station.status === "Maintenance" || station.status === "OutOfService";
}

export function connectorStatus(station: Station, number: number): Station["status"] {
  if (restricted(station)) return station.status;
  const connector = station.connectors?.find(item => item.number === number);
  // The station can be available while the selected connector is charging.
  return connector?.status ?? (station.connectorCount === 1 ? station.status : "Unknown");
}

export function hasAvailableConnector(station: Station) {
  if (restricted(station)) return false;
  return station.connectors?.length
    ? station.connectors.some(item => item.status === "Available")
    : station.status === "Available";
}

export function connectorAvailability(station: Station, language: Language) {
  if (station.connectorCount <= 1 || !station.connectors?.length || restricted(station) || station.status === "Unknown") return null;
  const available = station.connectors.filter(item => item.status === "Available").length;
  const count = `${available}/${station.connectorCount}`;
  return { count, text: language === "sq" ? `${count} të lirë` : `${count} available` };
}

export function remainingChargingMinutes(forecast: Forecast | null | undefined, now: number): number | null {
  if (!forecast) return null;
  const end = Date.parse(forecast.estimatedAvailableAt);
  const observed = Date.parse(forecast.observedAt);
  const validUntil = forecast.validUntil ? Date.parse(forecast.validUntil) : null;
  const maxAge = forecast.source === "Demo" ? 60 : 15;
  if (!Number.isFinite(now) || !Number.isFinite(end) || !Number.isFinite(observed)
    || validUntil !== null && (!Number.isFinite(validUntil) || validUntil <= now)
    || ["Calculated", "Simulator"].includes(forecast.source) && validUntil === null
    || observed > now + 60_000 ||
    now - observed > maxAge * 60_000 || end <= now || end > observed + 24 * 60 * 60_000)
    return null;
  return Math.ceil((end - now) / 60_000);
}
