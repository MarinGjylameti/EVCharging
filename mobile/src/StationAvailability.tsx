import { useState } from "react";
import { Text, View } from "react-native";
import type { Language, Station } from "../../contracts/account";
import { remainingChargingMinutes } from "../../shared/availability";
import { useForegroundPoll } from "./use-foreground-poll";
import { useUI } from "./ui";

export function StationAvailability({ station, language, stale }: { station: Station; language: Language; stale: boolean }) {
  const { colors } = useUI();
  const [now, setNow] = useState(Date.now);
  useForegroundPoll(async () => { setNow(Date.now()); }, 15000, station.status === "Charging" && !stale);
  if (station.status !== "Charging") return null;
  const sq = language === "sq", forecast = station.availabilityForecast;
  const remaining = stale ? null : remainingChargingMinutes(forecast, now);
  return <View style={{ padding: 14, gap: 6, borderRadius: 14, backgroundColor: colors.infoSurface, borderWidth: 1, borderColor: colors.infoBorder }}>
    <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: .7, color: colors.info }}>{sq ? "KOHA E MBETUR" : "TIME REMAINING"}</Text>
    {remaining !== null && forecast ? <>
      <Text style={{ fontSize: 20, fontWeight: "700", color: colors.info }}>{sq ? `Rreth ${remaining} min të mbetura` : `About ${remaining} min remaining`}</Text>
      <Text style={{ fontSize: 12, lineHeight: 18, color: colors.infoMuted }}>{sq ? "Lidhësi" : "Connector"} {forecast.connectorId} · {forecast.source === "Demo" ? (sq ? "shembull demo" : "demo example") : forecast.source === "Simulator" ? (sq ? "deri te objektivi i simulimit" : "until the simulation target") : forecast.source === "Calculated" ? (sq ? "deri në bateri të plotë" : "until the battery is full") : (sq ? "vlerësim nga pajisja" : "device estimate")}</Text>
      <Text style={{ fontSize: 12, lineHeight: 18, color: colors.infoMuted }}>{sq ? "Përfundimi i karikimit nuk garanton lirimin e lidhësit." : "Finishing the charge does not guarantee that the connector is free."}</Text>
    </> : <Text style={{ fontSize: 13, lineHeight: 19, color: colors.infoMuted }}>{stale ? (sq ? "Në pritje të rilidhjes dhe përditësimit të kohës." : "Waiting for reconnection and an updated estimate.") : (sq ? "Në pritje të një vlerësimi të ri nga karikuesi." : "Waiting for a fresh estimate from the charger.")}</Text>}
  </View>;
}
