import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { DriverChargingSession, Language } from "../../contracts/account";
import { useUI, themedStyles } from "./ui";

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
    <View accessible={false} style={layout.icon}><Text style={{ fontSize: 26, color: colors.onLime }}>ϟ</Text></View>
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={layout.title}>{title(session)}{!stale && session.energyKWh != null && Number.isFinite(session.energyKWh) ? " · "+session.energyKWh+" kWh" : ""}</Text>
      <Text style={layout.subtitle}>{session.stationName} · {sq ? "Lidhësi" : "Connector"} {session.connectorId}</Text>
    </View>
    <Text accessible={false} style={layout.arrow}>→</Text>
  </Pressable>)}</ScrollView>;
}

const shortcutStyles = themedStyles(colors => StyleSheet.create({
  container: { paddingHorizontal: 12, paddingVertical: 4, gap: 8 },
  button: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, backgroundColor: colors.strong, padding: 9, borderRadius: 14 },
  icon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.lime, borderRadius: 12 },
  title: { color: colors.onStrong, fontSize: 14, fontWeight: "700" },
  subtitle: { color: colors.onForest, fontSize: 12, lineHeight: 17 },
  arrow: { fontSize: 24, color: colors.lime },
}));
