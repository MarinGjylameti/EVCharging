import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { DriverChargingSession, Language } from "../../contracts/account";
import { Icon, useUI, themedStyles } from "./ui";

export function ActiveChargingShortcut({ sessions = [], language, currentStationId, currentConnector, stale, onOpen }: {
  sessions: DriverChargingSession[]; language: Language; currentStationId: string | null; currentConnector: number;
  stale: boolean; onOpen: (session: DriverChargingSession) => void;
}) {
  const { colors, scheme } = useUI();
  const layout = shortcutStyles[scheme];
  const sq = language === "sq";
  const active = sessions.filter(session => session.stoppedAt === null && session.status !== "Completed"
    && !(session.stationId === currentStationId && session.connectorId === currentConnector));
  const title = (session: DriverChargingSession) => stale ? (sq ? "Kontrollo seancën" : "Check session")
    : session.status === "Charging" ? (sq ? "Shko te karikimi" : "Return to charging")
    : (sq ? "Shiko seancën" : "View session");
  if (!active.length) return null;
  return <ScrollView style={{ maxHeight: 144, flexGrow: 0 }} contentContainerStyle={layout.container}>{active.map(session => <Pressable key={session.id} accessibilityRole="button"
    accessibilityLabel={`${title(session)}: ${session.stationName}, ${sq ? "lidhësi" : "connector"} ${session.connectorId}`}
    onPress={() => onOpen(session)} style={({ pressed }) => [layout.button, pressed && { opacity: .8 }]}>
    <View accessible={false} style={layout.icon}><Text style={{ fontSize: 22, fontWeight: "800", color: colors.onLime }}>ϟ</Text></View>
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={layout.title}>{title(session)}{!stale && session.energyKWh != null && Number.isFinite(session.energyKWh) ? " · "+session.energyKWh+" kWh" : ""}</Text>
      <Text style={layout.subtitle}>{session.stationName} · {sq ? "Lidhësi" : "Connector"} {session.connectorId}</Text>
    </View>
    <View accessible={false} style={layout.arrow}><Icon name="chevronRight" size={18} color={colors.onLime}/></View>
  </Pressable>)}</ScrollView>;
}

const shortcutStyles = themedStyles(colors => StyleSheet.create({
  container: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2, gap: 8 },
  button: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, backgroundColor: colors.cockpit, paddingVertical: 9, paddingLeft: 9, paddingRight: 12, borderRadius: 22, borderWidth: 1, borderColor: colors.cockpitLine,
    shadowColor: "#000000", shadowOpacity: .16, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  icon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", backgroundColor: colors.lime, borderRadius: 21 },
  title: { color: colors.onCockpit, fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  subtitle: { color: colors.cockpitMuted, fontSize: 12, lineHeight: 17 },
  arrow: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.lime, alignItems: "center", justifyContent: "center" },
}));
