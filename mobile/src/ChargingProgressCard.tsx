import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { DriverChargingSession, Language } from "../../contracts/account";
import { chargingEstimate, formatChargingEstimate, chargingEstimateNotes, chargingBatteryReading, chargingConnectionLostNote } from "../../shared/charging-estimate";
import { chargingDuration, chargingValues } from "./station-data";
import { messages } from "./i18n";
import { Button, Notice, useUI, themedStyles } from "./ui";

const sessionLabels: Record<string, [string, string]> = {
  Charging: ["Në karikim", "Charging"], Connecting: ["Makina po lidhet", "Connecting vehicle"],
  PausedByVehicle: ["Në pauzë nga makina", "Paused by vehicle"], PausedByCharger: ["Në pauzë nga pika", "Paused by charger"],
  Finishing: ["Duke përfunduar", "Finishing"], Completed: ["Karikimi përfundoi", "Charge completed"],
  ConnectionLost: ["Karikuesi është shkëputur", "Charger disconnected"], Faulted: ["Pika raportoi defekt", "Charger reported a fault"],
  Unavailable: ["Pika është jashtë shërbimit", "Charger unavailable"],
};

export function ChargingProgressCard({ session, language, now, stale, onOpenProfile, controls }: {
  session: DriverChargingSession; language: Language; now: number; stale: boolean; onOpenProfile?: () => void;
  controls?: ReactNode;
}) {
  const { styles, colors, scheme } = useUI();
  const layout = progressStyles[scheme];
  const sq = language === "sq", t = messages[language];
  const ended = session.stoppedAt !== null;
  const values = chargingValues(session, now, stale);
  const batteryReading = chargingBatteryReading(session, now, stale), battery = batteryReading.value;
  const estimate = chargingEstimate(session, now, stale);
  const faulted = !ended && (session.status === "Faulted" || session.status === "Unavailable" || !!session.faultCode && session.faultCode !== "NoError");
  const paused = !ended && (session.status === "PausedByVehicle" || session.status === "PausedByCharger");
  const charging = !ended && !stale && !faulted && session.status === "Charging";
  const state = ended ? sessionLabels.Completed[sq ? 0 : 1] : stale ? (sq ? "Në pritje të përditësimit" : "Waiting for an update")
    : faulted ? sessionLabels.Faulted[sq ? 0 : 1] : sessionLabels[session.status]?.[sq ? 0 : 1] ?? (sq ? "Në pritje të statusit" : "Awaiting status");
  const number = (value: number | null, digits = 2) => value === null || !Number.isFinite(value) ? "—"
    : new Intl.NumberFormat(sq ? "sq-AL" : "en-GB", { maximumFractionDigits: digits }).format(value);
  const batteryNote = ended ? (battery === null ? (sq ? "Pajisja nuk raportoi nivelin e baterisë" : "No battery level was reported") : (sq ? "Matja e fundit e baterisë" : "Last reported battery level")) : batteryReading.stale ? (sq ? "Përqindja e fundit · në pritje të përditësimit" : "Last battery level · awaiting an update") : battery !== null ? (sq ? "Niveli i raportuar nga pajisja" : "Battery level reported by the charger")
    : stale ? chargingEstimateNotes.stale[sq ? 0 : 1] : session.stateOfCharge == null ? chargingEstimateNotes.missingBattery[sq ? 0 : 1]
    : chargingEstimateNotes.staleBattery[sq ? 0 : 1];
  const start = new Date(session.isDemo ? session.startReceivedAt ?? session.startedAt : session.startedAt);
  const started = Number.isFinite(start.getTime()) ? start.toLocaleString(sq ? "sq-AL" : "en-GB", {
    timeZone: "Europe/Tirane", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }) : "—";
  const lastReading = session.lastMeasurementReceivedAt && Number.isFinite(Date.parse(session.lastMeasurementReceivedAt)) ? new Date(session.lastMeasurementReceivedAt).toLocaleTimeString(sq ? "sq-AL" : "en-GB", { timeZone: "Europe/Tirane", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }) : null;
  const metrics = [
    { label: t.energy, value: number(values.energy, 3), unit: "kWh" },
    { label: sq ? "Fuqia aktuale" : "Current power", value: number(values.power, 3), unit: "kW" },
    { label: t.calculatedCost, value: number(session.completionWarning ? null : values.cost), unit: session.currency },
    { label: sq ? "Koha e seancës" : "Session time", value: chargingDuration(session, now), unit: "" },
  ];

  const primary = battery === null ? metrics.shift() : undefined;
  return <View style={layout.card}>
    <View style={layout.banner}>
      <View style={layout.heading}>
        <Text accessibilityRole="header" style={layout.headingTitle}>{onOpenProfile ? (sq ? "Seanca jote" : "Your session") : (sq ? "Monitorimi" : "Monitor")}</Text>
        <View style={[layout.status, { backgroundColor: stale ? "#e8eeeb" : faulted ? "#ffe2db" : paused ? "#ffedc2" : charging || ended ? colors.lime : "#e8eeeb" }]}>
          <Text style={[layout.statusText, { color: faulted && !stale ? "#8a3025" : paused && !stale ? "#654716" : colors.onLime }]}>{state}</Text>
        </View>
      </View>
      <View style={layout.batteryHeading}>
        <View style={{ flexGrow: 1, minWidth: 116, gap: 2 }}>
          <Text style={layout.bannerLabel}>{primary?.label ?? (sq ? "Niveli i baterisë" : "Battery level")}</Text>
          <Text style={layout.percentage}>{primary?.value ?? number(battery, 1)}<Text style={layout.percentUnit}>{primary ? " kWh" : " %"}</Text></Text>
        </View>
        {!ended && estimate.minutes !== null && <View style={layout.estimate}>
          <Text style={layout.bannerLabel}>{sq ? "Deri në 100%" : "Time until battery is full"}</Text>
          <Text style={layout.estimateValue}>{`≈ ${formatChargingEstimate(estimate.minutes)}`}</Text>
        </View>}
      </View>
      {battery !== null && <View style={layout.meter}>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={sq ? "Niveli i baterisë" : "Battery level"}
          accessibilityValue={{ min: 0, max: 100, now: battery, text: `${number(battery, 1)}%${batteryReading.stale ? ` · ${batteryNote}` : ""}` }} style={layout.track}>
          <View style={[layout.fill, { width: `${battery}%`, backgroundColor: charging && !batteryReading.stale ? colors.lime : "#a8bcb1" }]}/>
        </View>
        <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={layout.meterMarks}>
          {[20, 40, 60, 80].map(mark => <View key={mark} style={[layout.mark, { left: `${mark}%` }]}/>)}
        </View>
      </View>}
      <Text style={layout.bannerNote}>{batteryNote}</Text>
      <View style={layout.metrics}>{metrics.map(metric => <View key={metric.label} style={layout.metric}>
        <Text style={layout.bannerLabel}>{metric.label}</Text>
        <Text style={layout.metricValue}>{metric.value}{metric.unit ? <Text style={layout.unit}> {metric.unit}</Text> : null}</Text>
      </View>)}</View>
      {controls}
    </View>
    <View style={layout.details}>
      {!ended && session.status === "ConnectionLost" && <Text style={styles.body}>{chargingConnectionLostNote[sq ? 0 : 1]}</Text>}
      {!ended && <Text style={styles.body}>{estimate.reason ? chargingEstimateNotes[estimate.reason][sq ? 0 : 1]
        : (sq ? "Koha e përafërt bazohet në fuqinë aktuale." : "Estimated time is based on the current power.")}</Text>}
      {onOpenProfile && !ended && estimate.reason === "missingCapacity" && <Button title={sq ? "Plotëso profilin" : "Update profile"} secondary onPress={onOpenProfile}/>}
      <Text style={styles.body}>{t.started}: {started}</Text>
      {lastReading && <Text style={styles.body}>{sq ? "Matja e fundit e seancës" : "Last session reading"}: {lastReading}</Text>}
      {session.completionWarning && <Notice text={sq ? "Matja përfundimtare kërkon verifikim. Kostoja finale nuk është konfirmuar." : "The final reading needs verification. Final cost has not been confirmed."}/>}
      {session.faultCode && session.faultCode !== "NoError" && <Notice text={`${sq ? "Pika raportoi defekt" : "Charger reported a fault"}: ${session.faultCode}`}/>}
      <Text style={styles.body}>{t.noPayment}</Text>
    </View>
  </View>;
}

const progressStyles = themedStyles(colors => StyleSheet.create({
  card: { borderRadius: 18, backgroundColor: colors.surface, overflow: "hidden" },
  banner: { backgroundColor: colors.forest, padding: 16, gap: 12 },
  heading: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  headingTitle: { color: colors.onStrong, fontSize: 18, fontWeight: "700" },
  status: { alignSelf: "flex-start", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, maxWidth: "100%" },
  statusText: { fontSize: 13, fontWeight: "600", flexShrink: 1 },
  batteryHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: 12 },
  bannerLabel: { color: colors.onForest, fontSize: 13, flexShrink: 1 },
  percentage: { color: colors.onStrong, fontSize: 42, fontWeight: "700", letterSpacing: -2, fontVariant: ["tabular-nums"] },
  percentUnit: { fontSize: 24, fontWeight: "400", color: "#dce9e1", letterSpacing: 0 },
  meter: { justifyContent: "center" },
  track: { height: 16, borderRadius: 8, backgroundColor: "#365047", overflow: "hidden" },
  fill: { height: "100%", borderRadius: 8 },
  meterMarks: { position: "absolute", left: 0, right: 0, height: 16 },
  mark: { position: "absolute", width: 2, height: "100%", backgroundColor: "#102822" },
  bannerNote: { color: "#c2d8cb", fontSize: 12, lineHeight: 18 },
  details: { padding: 18, gap: 8 },
  estimate: { flexShrink: 1, backgroundColor: "#203e35", borderRadius: 12, padding: 10, gap: 4 },
  estimateValue: { fontSize: 21, fontWeight: "700", color: colors.lime, fontVariant: ["tabular-nums"] },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { flexBasis: "43%", flexGrow: 1, minWidth: 102, gap: 4, paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#ffffff33" },
  metricValue: { fontSize: 21, color: colors.onStrong, fontWeight: "700", fontVariant: ["tabular-nums"] },
  unit: { fontSize: 13, fontWeight: "400", color: colors.onForest },
}));
