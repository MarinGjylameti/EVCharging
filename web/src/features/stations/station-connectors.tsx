import Link from "next/link";
import type { Language, Station } from "../../../../contracts/account";
import { connectorAvailability, connectorStatus } from "@/lib/availability";

export const stationLabels: Record<Station["status"], Record<Language, string>> = {
  Available: { sq: "E lirë", en: "Available" }, Occupied: { sq: "E zënë", en: "Occupied" },
  Charging: { sq: "Në karikim", en: "Charging" }, OutOfService: { sq: "Jashtë funksionit", en: "Out of service" },
  Maintenance: { sq: "Në mirëmbajtje", en: "Maintenance" }, Unknown: { sq: "Pa informacion aktual", en: "No current information" },
};

export function stationStatusLabel(station: Station, language: Language) {
  const availability = connectorAvailability(station, language);
  return availability && station.status === "Available" ? availability.text : stationLabels[station.status][language];
}

export function StationConnectors({ station, language, view, selectedConnector, linkBase = "/driver/stations" }: {
  station: Station; language: Language; view: "driver" | "operations"; selectedConnector?: number; linkBase?: string;
}) {
  const sq = language === "sq";
  const rows = Array.from({ length: station.connectorCount }, (_, index) => {
    const number = index + 1;
    const status = connectorStatus(station, number);
    const label = sq && status === "Available" ? "I lirë" : sq && status === "Occupied" ? "I zënë" : stationLabels[status][language];
    const content = <>
      <strong>{sq ? "Lidhësi" : "Connector"} {number}</strong>
      <span><i className={`station-dot status-${status.toLowerCase()}`} />{label}</span>
    </>;
    return view === "driver"
      ? <Link key={number} href={`${linkBase}/${station.id}?connector=${number}`}
          aria-current={number === selectedConnector ? "page" : undefined}>{content}<b aria-hidden="true">›</b></Link>
      : <li key={number}>{content}</li>;
  });
  return view === "driver"
    ? <nav className="station-connectors" aria-label={sq ? "Zgjidh lidhësin" : "Choose connector"}>{rows}</nav>
    : <ul className="station-connectors" aria-label={sq ? "Gjendja e lidhësve" : "Connector status"}>{rows}</ul>;
}
