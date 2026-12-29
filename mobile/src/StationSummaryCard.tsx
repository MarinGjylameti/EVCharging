import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Language, Station } from "../../contracts/account";
import { connectorState, stationSummaryState } from "./station-data";
import { messages } from "./i18n";
import { StationAvailability } from "./StationAvailability";
import { Button, useUI, themedStyles } from "./ui";

type SummaryProps = { station: Station; distance?: string; language: Language; stale: boolean };
type Actions = { onOpen: (connector: number) => void; onNavigate: () => void; onClose: () => void; readOnly?: boolean };

export function StationSummaryCard(props: SummaryProps | (SummaryProps & Actions)) {
  const { station, distance, language, stale } = props;
  const actions = "onOpen" in props ? props : null;
  const { styles, colors, scheme } = useUI();
  const layout = summaryStyles[scheme];
  const sq = language === "sq", t = messages[language], status = stationSummaryState(station, language);
  const multiple = !station.isDemo && station.connectorCount > 1;
  if (!actions) return <View style={styles.card}>
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[styles.label, { fontSize: 17 }]}>{station.name}</Text>
        <Text style={styles.body}>{station.address} · {station.city}</Text>
      </View>
      <Text style={styles.label}>{distance} ›</Text>
    </View>
    <View style={styles.wrap}>
      <Text style={styles.tag}>{stale ? (sq ? "E fundit · " : "Last · ") : ""}{status.text}</Text>
      <Text style={styles.body}>{station.connectorCount} × {station.connectorType} · {station.powerKW} kW</Text>
      <Text style={styles.body}>{station.pricePerKWh} {station.currency}/kWh</Text>
    </View>
    {station.isDemo && <Text style={layout.demo}>{t.demoStations}</Text>}
  </View>;
  const { onOpen, onNavigate, onClose, readOnly } = actions;
  const summary = <View style={layout.summary}>
    <View style={layout.heading}>
      <View accessible={false} style={layout.icon}><Text style={layout.bolt}>ϟ</Text></View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text accessibilityRole="header" style={layout.name}>{station.name}</Text>
      </View>
      {onClose && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Mbyll detajet e pikës" : "Close station details"} onPress={onClose} style={layout.close}><Text style={{ fontSize: 24, color: colors.muted }}>×</Text></Pressable>}
    </View>
    <View style={layout.status}>
      <View style={[layout.dot, { backgroundColor: stale ? colors.muted : status.color }]}/>
      <Text style={{ color: stale ? colors.muted : scheme === "dark" ? colors.text : status.color, fontWeight: "600", fontSize: 13, flexShrink: 1 }}>{stale ? `${sq ? "Gjendja e fundit" : "Last status"}: ` : ""}{status.text}</Text>
    </View>
    <Text style={styles.body}>{station.address} · {station.city}{distance && " · " + distance}</Text>
    <View style={layout.specs}>
      <View style={layout.spec}><Text style={layout.caption}>{sq ? "Fuqia" : "Power"}</Text><Text style={layout.value}>{station.powerKW} <Text style={layout.unit}>kW</Text></Text></View>
      <View style={layout.spec}><Text style={layout.caption}>{sq ? "Lidhësit" : "Connectors"}</Text><Text style={layout.value}>{station.connectorCount} × {station.connectorType}</Text></View>
      <View style={layout.spec}><Text style={layout.caption}>{sq ? "Tarifa" : "Rate"}</Text><Text style={layout.value}>{new Intl.NumberFormat(sq ? "sq-AL" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(station.pricePerKWh)} <Text style={layout.unit}>{station.currency} / kWh</Text></Text></View>
    </View>
  </View>;
  return <View style={{ gap: 12 }}>
    {summary}
    {multiple && <View style={{ gap: 8 }}>
      <Text style={styles.label}>{sq ? "Zgjidh lidhësin" : "Choose a connector"}</Text>
      {Array.from({ length: station.connectorCount }, (_, index) => {
        const number = index + 1, state = connectorState(station, number, language);
        const color = stale ? colors.muted : state.color;
        return <Pressable key={number} accessibilityRole="button" onPress={() => onOpen(number)}
          accessibilityHint={readOnly ? (sq ? "Hap monitorimin" : "Open monitor") : (sq ? "Hap detajet e karikimit" : "Open charging details")}
          style={({ pressed }) => [layout.connector, pressed && { borderColor: colors.green }]}>
          <View style={[layout.dot, { backgroundColor: color }]}/>
          <Text style={layout.connectorName}>{sq ? "Lidhësi" : "Connector"} {number}</Text>
          <Text style={{ color: !stale && scheme === "dark" ? colors.text : color, fontWeight: "600", flexShrink: 1, textAlign: "right" }}>{state.text}</Text>
          <Text accessible={false} style={layout.chevron}>›</Text>
        </Pressable>;
      })}
    </View>}
    <StationAvailability station={station} language={language} stale={stale}/>
    <View style={layout.actions}>
      {!multiple && <View style={layout.action}><Button title={readOnly ? (sq ? "Hap monitorimin" : "Open monitor") : (sq ? "Hap karikimin" : "Open charging")} onPress={() => onOpen(1)}/></View>}
      <View style={layout.action}><Button title={t.openInMaps} secondary onPress={onNavigate}/></View>
    </View>
    {station.isDemo && <Text style={layout.demo}>{t.demoStations} {t.verifyDemoLocation}</Text>}
  </View>;
}

const summaryStyles = themedStyles(colors => StyleSheet.create({
  summary: { gap: 14 },
  chevron: { color: colors.green, fontSize: 24, width: 24, textAlign: "center" },
  heading: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.strong, alignItems: "center", justifyContent: "center" },
  bolt: { fontSize: 29, fontWeight: "700", color: colors.lime },
  name: { fontSize: 20, fontWeight: "700", color: colors.text },
  close: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" },
  status: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 7, backgroundColor: colors.soft, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, maxWidth: "100%" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  connector: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 54, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12 },
  connectorName: { flexGrow: 1, fontWeight: "700", color: colors.text },
  specs: { flexDirection: "row", flexWrap: "wrap", gap: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 },
  spec: { minWidth: 78, flexGrow: 1, gap: 4 },
  caption: { fontSize: 12, color: colors.muted },
  value: { fontSize: 17, fontWeight: "600", color: colors.text },
  unit: { fontSize: 12, fontWeight: "400" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  action: { minWidth: 120, flexGrow: 1, flexBasis: "44%" },
  demo: { fontSize: 12, lineHeight: 18, color: colors.muted },
}));
