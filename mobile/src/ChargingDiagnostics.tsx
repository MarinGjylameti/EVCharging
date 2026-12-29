import { useState } from "react";
import { Text } from "react-native";
import type { Language, StationCharging } from "../../contracts/account";
import { createChargingTestReport } from "../../shared/charging-test-report";
import { messages } from "./i18n";
import { shareFile } from "./share-file";
import { Button, Card, Notice, useUI } from "./ui";

export function ChargingDiagnostics({ view, language }: { view: StationCharging; language: Language }) {
  const [open, setOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState(false);
  const { styles } = useUI();
  const sq = language === "sq";
  const data = view.diagnostics;
  if (view.inUse || !data) return null;
  async function share() {
    setSharing(true);
    setError(false);
    try {
      const report = createChargingTestReport({ source: "charger-view", station: view.station, view });
      await shareFile("greencharge-diagnostics-" + Date.now() + ".json", JSON.stringify(report, null, 2), "application/json");
    } catch { setError(true); }
    finally { setSharing(false); }
  }
  return <>
    <Button secondary title={open ? (sq ? "Fshih diagnostikimin" : "Hide diagnostics") :
      (sq ? "Diagnostikimi OCPP" : "OCPP diagnostics")} onPress={() => setOpen(!open)}/>
    {open && <Card>
      <Text selectable style={styles.label}>{sq ? "Transaksioni" : "Transaction"} · {data.externalSessionId ?? "—"}</Text>
      <Text style={styles.body}>{sq ? "Matësi fillestar" : "Starting meter"} · {data.meterStartWh ?? "—"} Wh</Text>
      {data.stopReason && <Text style={styles.body}>{sq ? "Arsyeja e ndalimit" : "Stop reason"} · {data.stopReason}</Text>}
      {data.lastCommand && <Text style={styles.label}>{data.lastCommand.action} · {data.lastCommand.accepted
        ? (sq ? "Pranuar" : "Accepted") : (sq ? "Refuzuar" : "Rejected")}</Text>}
      {data.lastFailure && <Notice text={[data.lastFailure.action, data.lastFailure.failureCode, data.lastFailure.description].filter(Boolean).join(" · ")}/>}
      {data.samples.map((sample, i) => <Text key={i} selectable style={styles.body}>
        {[sample.measurand, sample.phase, sample.value, sample.unit, new Date(sample.observedAt).toLocaleString(sq?"sq-AL":"en-GB")].filter(Boolean).join(" · ")}
      </Text>)}
      {error && <Notice text={messages[language].genericError}/>}
      <Button secondary disabled={sharing} title={sq ? "Eksporto raportin · JSON" : "Export report · JSON"} onPress={() => void share()}/>
    </Card>}
  </>;
}
