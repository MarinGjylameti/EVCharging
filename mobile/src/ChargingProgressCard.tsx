import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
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
  const chip = stale ? { bg: colors.cockpitLine, ink: colors.cockpitMuted } : faulted ? { bg: "#ff8a7a24", ink: "#ffb4a3" } : paused ? { bg: "#ffc56b24", ink: "#ffd48a" }
    : charging || ended ? { bg: colors.lime + "24", ink: colors.lime } : { bg: colors.cockpitLine, ink: colors.cockpitMuted };
  return <View style={layout.card}>
    <View style={layout.banner}>
      <View accessible={false} pointerEvents="none" style={layout.glow}/>
      <View accessible={false} pointerEvents="none" style={layout.glowCore}/>
      <View style={layout.heading}>
        <Text accessibilityRole="header" style={layout.headingTitle}>{onOpenProfile ? (sq ? "Seanca jote" : "Your session") : (sq ? "Monitorimi" : "Monitor")}</Text>
        <View style={[layout.status, { backgroundColor: chip.bg }]}>
          {charging ? <LiveDot color={colors.lime}/> : <View style={[layout.statusDot, { backgroundColor: chip.ink }]}/>}
          <Text style={[layout.statusText, { color: chip.ink }]}>{state}</Text>
        </View>
      </View>
      <View style={layout.batteryHeading}>
        <View style={{ flexGrow: 1, minWidth: 130, gap: 0 }}>
          <Text style={layout.bannerLabel}>{primary?.label ?? (sq ? "Niveli i baterisë" : "Battery level")}</Text>
          <Text style={layout.percentage}>{primary?.value ?? number(battery, 1)}<Text style={layout.percentUnit}>{primary ? " kWh" : "%"}</Text></Text>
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
          {[10, 20, 30, 40, 50, 60, 70, 80, 90].map(mark => <View key={mark} style={[layout.mark, { left: `${mark}%` }]}/>)}
        </View>
        <View accessible={false} style={layout.cap}/>
      </View>}
      <Text style={layout.bannerNote}>{batteryNote}</Text>
      {controls}
      <View style={layout.metrics}>{metrics.map(metric => <View key={metric.label} style={layout.metric}>
        <Text style={layout.bannerLabel}>{metric.label}</Text>
        <Text style={layout.metricValue}>{metric.value}{metric.unit ? <Text style={layout.unit}> {metric.unit}</Text> : null}</Text>
      </View>)}</View>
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

// A soft pulse marks live charging without moving any value on screen.
function LiveDot({ color }: { color: string }) {
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <View accessible={false} style={{ width: 10, height: 10, alignItems: "center", justifyContent: "center" }}>
    <Animated.View style={{ position: "absolute", width: 10, height: 10, borderRadius: 5, backgroundColor: color, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.55, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }}/>
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }}/>
  </View>;
}

const progressStyles = themedStyles(colors => StyleSheet.create({
  card: { borderRadius: 28, backgroundColor: colors.surface, overflow: "hidden", borderWidth: 1, borderColor: colors.cockpitLine },
  banner: { backgroundColor: colors.cockpit, padding: 20, gap: 16, overflow: "hidden" },
  glow: { position: "absolute", top: -150, right: -110, width: 320, height: 320, borderRadius: 160, backgroundColor: colors.lime + "0c" },
  glowCore: { position: "absolute", top: -80, right: -40, width: 180, height: 180, borderRadius: 90, backgroundColor: colors.lime + "0a" },
  heading: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  headingTitle: { color: colors.cockpitMuted, fontSize: 13, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase" },
  status: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, maxWidth: "100%" },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13, fontWeight: "700", flexShrink: 1 },
  batteryHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 },
  bannerLabel: { color: colors.cockpitMuted, fontSize: 13, flexShrink: 1 },
  percentage: { color: colors.onCockpit, fontSize: 72, lineHeight: 80, fontWeight: "200", letterSpacing: -3, fontVariant: ["tabular-nums"] },
  percentUnit: { fontSize: 30, fontWeight: "300", color: colors.cockpitMuted, letterSpacing: 0 },
  meter: { justifyContent: "center", marginRight: 6 },
  track: { height: 30, borderRadius: 10, backgroundColor: colors.cockpitLine, overflow: "hidden", borderWidth: 2, borderColor: "#ffffff14" },
  fill: { height: "100%", borderRadius: 8 },
  meterMarks: { position: "absolute", left: 0, right: 0, height: 30 },
  mark: { position: "absolute", width: 3, height: "100%", backgroundColor: colors.cockpit },
  cap: { position: "absolute", right: -7, width: 5, height: 12, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.cockpitLine },
  bannerNote: { color: colors.cockpitMuted, fontSize: 12, lineHeight: 18, marginTop: -6 },
  details: { padding: 18, gap: 8 },
  estimate: { flexShrink: 1, alignItems: "flex-end", gap: 2, paddingBottom: 10 },
  estimateValue: { fontSize: 22, fontWeight: "700", color: colors.lime, fontVariant: ["tabular-nums"] },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { flexBasis: "45%", flexGrow: 1, minWidth: 120, gap: 6, padding: 14, borderRadius: 18, backgroundColor: "#ffffff0a", borderWidth: 1, borderColor: "#ffffff0d" },
  metricValue: { fontSize: 22, color: colors.onCockpit, fontWeight: "600", letterSpacing: -.4, fontVariant: ["tabular-nums"] },
  unit: { fontSize: 13, fontWeight: "400", color: colors.cockpitMuted },
}));