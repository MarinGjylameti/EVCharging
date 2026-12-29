import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type { Language, Station } from "../../contracts/account";
import { readChargingLabel } from "../../shared/charging-qr";
import { request } from "./api";
import { isStationId } from "./config";
import { errorText } from "./i18n";
import { Button, Notice } from "./ui";

const scanner = requireOptionalNativeModule<{ scan(): Promise<string | null> }>("GreenChargeScanner");

export function ScanToCharge({ token, stations, language, onOpenStation }: {
  token: string; stations: Station[]; language: Language;
  onOpenStation: (stationId: string, connector: number, expectedDeviceIdentity?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pendingScan = useRef<AbortController | null>(null);
  useEffect(() => () => pendingScan.current?.abort(), []);
  if (!scanner) return null;

  async function scan() {
    if (!scanner || pendingScan.current) return;
    const controller = new AbortController();
    pendingScan.current = controller;
    setBusy(true);
    setError("");
    try {
      const value = await scanner.scan().catch(() => { throw new Error(Platform.OS === "ios" ? "ios_scanner_unavailable" : "scanner_unavailable"); });
      if (controller.signal.aborted || value === null) return;
      const label = readChargingLabel(value);
      if (!label) throw new Error("invalid_connector");

      if (label.kind === "station") {
        const station = stations.find(s => s.id === label.stationId && !s.isArchived && !s.isDemo);
        if (!station || label.connector > station.connectorCount) throw new Error("invalid_connector");
        onOpenStation(station.id, label.connector);
        return;
      }

      const result = await request<{ stationId: string }>(
        `/driver/charge-points/${label.identity}/connectors/${label.connector}`,
        token, "GET", undefined, controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!isStationId(result?.stationId)) throw new Error("invalid_connector");
      onOpenStation(result.stationId, label.connector, label.identity);
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorText(failure, language));
    } finally {
      pendingScan.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const sq = language === "sq";
  return <View style={{ gap: 6 }}>
    <Button title={busy ? "…" : "QR"} accessibilityLabel={sq ? "Skano QR të karikuesit" : "Scan charger QR"}
      tone="accent" compact disabled={busy} onPress={scan}/>
    {error && <Notice text={error}/>}
  </View>;
}
