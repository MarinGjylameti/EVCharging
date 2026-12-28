import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type { Language, Station } from "../../contracts/account";
import { readChargingLabel } from "../../shared/charging-qr";
import { request } from "./api";
import { errorText, messages } from "./i18n";
import { Button, Notice } from "./ui";

const scanner = requireOptionalNativeModule<{ scan(): Promise<string | null> }>("GreenChargeScanner");

export function ScanToCharge({ token, stations, language, onPending }: {
  token: string; stations: Station[]; language: Language;
  onPending: (stationId: string, connector: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  if (Platform.OS !== "android" || !scanner) return null;

  async function scan() {
    if (!scanner || running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await scanner.scan().catch(() => { throw new Error("scanner_unavailable"); });
      if (!mounted.current || value === null) return;
      const label = readChargingLabel(value);
      if (!label) throw new Error("invalid_connector");
      let stationId: string;

      try {
        if (label.kind === "station") {
          const station = stations.find(s => s.id === label.stationId && !s.isArchived && !s.isDemo);
          if (!station || label.connector > station.connectorCount) throw new Error("invalid_connector");
          stationId = station.id;
          await request(`/driver/stations/${stationId}/connectors/${label.connector}/start`, token, "POST");
        } else {
          const result = await request<{ stationId: string }>(`/driver/charge-points/${label.identity}/connectors/${label.connector}/start`, token, "POST");
          if (!result?.stationId) throw new Error("start_unconfirmed");
          stationId = result.stationId;
        }
      } catch (failure) {
        if (failure instanceof Error && failure.message === "service_unavailable") throw new Error("start_unconfirmed");
        throw failure;
      }
      if (mounted.current) onPending(stationId, label.connector);
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, language));
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
    <Button title={busy ? messages[language].working : language === "sq" ? "Skano QR dhe nis karikimin" : "Scan QR to start charging"}
      disabled={busy} onPress={scan}/>
    {error && <Notice text={error}/>}
  </View>;
}
