import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Language, Station } from "../../contracts/account";
import { connectorState, stationSummaryState } from "./station-data";
import { messages } from "./i18n";
import { StationAvailability } from "./StationAvailability";
import { Button, Icon, useUI, themedStyles } from "./ui";

type SummaryProps = { station: Station; distance?: string; language: Language; stale: boolean };
type Actions = { onOpen: (connector: number) => void; onNavigate: () => void; onClose: () => void; readOnly?: boolean };

export function StationSummaryCard(props: SummaryProps | (SummaryProps & Actions)) {
  const { station, distance, language, stale } = props;
  const actions = "onOpen" in props ? props : null;
  const { styles, colors, scheme } = useUI();
  const layout = summaryStyles[scheme];
  const sq = language === "sq", t = messages[language], status = stationSummaryState(station, language);
  const multiple = !station.isDemo && station.connectorCount > 1;
  const tint = stale ? colors.muted : status.color;
  const statusInk = stale ? colors.muted : scheme === "dark" ? colors.text : status.color;
  const price = new Intl.NumberFormat(sq ? "sq-AL" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(station.pricePerKWh);
  const segments = Array.from({ length: Math.max(1, Math.min(station.connectorCount || 1, 8)) }, (_, index) => stale ? colors.track : connectorState(station, index + 1, language).color);
  if (!actions) return <View style={layout.listItem}>
    <View style={layout.listRow}>
      <View accessible={false} style={[layout.listIcon, { backgroundColor: tint + "1f" }]}>
        <View style={[layout.listIconCore, { backgroundColor: tint }]}><Text allowFontScaling={false} style={layout.listBolt}>ϟ</Text></View>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={layout.listName} numberOfLines={2}>{station.name}</Text>
        <Text style={layout.listMeta} numberOfLines={1}>{station.address} · {station.city}</Text>
      </View>
      {distance ? <View style={layout.distance}><Icon name="map" size={13} color={colors.accentText}/><Text style={layout.listDistance}>{distance}</Text></View> : null}
    </View>
    <View accessible={false} style={layout.segments}>{segments.map((color, index) => <View key={index} style={[layout.segment, { backgroundColor: color }]}/>)}</View>
    <View style={layout.listFoot}>
      <Text style={[layout.listStatus, { color: statusInk }]} numberOfLines={1}>{stale ? (sq ? "E fundit · " : "Last · ") : ""}{status.text}</Text>
      <Text style={layout.listSpec}>{station.powerKW} kW</Text>
      <Text style={layout.listSpec}>{station.pricePerKWh} {station.currency}/kWh</Text>
    </View>
    {station.isDemo && <Text style={layout.demo}>{t.demoStations}</Text>}
  </View>;
  const { onOpen, onNavigate, onClose, readOnly } = actions;
  return <View style={{ gap: 16 }}>
    <View style={layout.heading}>
      <View accessible={false} style={layout.icon}><Text style={layout.bolt}>ϟ</Text></View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text accessibilityRole="header" style={layout.name}>{station.name}</Text>
        <Text style={layout.address}>{station.address} · {station.city}{distance && " · " + distance}</Text>
      </View>
      {onClose && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Mbyll detajet e pikës" : "Close station details"} onPress={onClose}
        style={({ pressed }) => [layout.close, pressed && { opacity: .6 }]}><Icon name="close" size={18} color={colors.text}/></Pressable>}
    </View>
    <View style={[layout.status, { backgroundColor: tint + "1a" }]}>
      <View style={[layout.dot, { backgroundColor: tint }]}/>
      <Text style={{ color: statusInk, fontWeight: "700", fontSize: 13, flexShrink: 1 }}>{stale ? `${sq ? "Gjendja e fundit" : "Last status"}: ` : ""}{status.text}</Text>
    </View>
    <View style={layout.specs}>
      <View style={layout.spec}><Icon name="bolt" size={16} color={colors.accentText}/><Text style={layout.caption}>{sq ? "Fuqia" : "Power"}</Text><Text style={layout.value}>{station.powerKW} <Text style={layout.unit}>kW</Text></Text></View>
      <View style={layout.spec}><Icon name="plug" size={16} color={colors.accentText}/><Text style={layout.caption}>{sq ? "Lidhësit" : "Connectors"}</Text><Text style={layout.value} numberOfLines={2}>{station.connectorCount} × {station.connectorType}</Text></View>
      <View style={layout.spec}><Icon name="tag" size={16} color={colors.accentText}/><Text style={layout.caption}>{sq ? "Tarifa" : "Rate"}</Text><Text style={layout.value}>{price} <Text style={layout.unit}>{station.currency}/kWh</Text></Text></View>
    </View>
    {multiple && <View style={{ gap: 8 }}>
      <Text style={styles.section}>{sq ? "Zgjidh lidhësin" : "Choose a connector"}</Text>
      {Array.from({ length: station.connectorCount }, (_, index) => {
        const number = index + 1, state = connectorState(station, number, language);
        const color = stale ? colors.muted : state.color;
        return <Pressable key={number} accessibilityRole="button" onPress={() => onOpen(number)}
          accessibilityHint={readOnly ? (sq ? "Hap monitorimin" : "Open monitor") : (sq ? "Hap detajet e karikimit" : "Open charging details")}
          style={({ pressed }) => [layout.connector, pressed && { borderColor: colors.green, backgroundColor: colors.soft }]}>
          <View style={[layout.connectorBadge, { backgroundColor: color + "1f" }]}><Text style={[layout.connectorNumber, { color: !stale && scheme === "dark" ? colors.text : color }]}>{number}</Text></View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={layout.connectorName}>{sq ? "Lidhësi" : "Connector"} {number}</Text>
            <Text style={{ color: !stale && scheme === "dark" ? colors.muted : color, fontWeight: "600", fontSize: 13 }}>{state.text}</Text>
          </View>
          <Icon name="chevronRight" size={18} color={colors.muted}/>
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
  heading: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  icon: { width: 54, height: 54, borderRadius: 18, backgroundColor: colors.cockpit, alignItems: "center", justifyContent: "center" },
  bolt: { fontSize: 30, fontWeight: "800", color: colors.lime },
  name: { fontSize: 22, fontWeight: "700", letterSpacing: -.5, color: colors.text },
  address: { fontSize: 14, lineHeight: 20, color: colors.muted },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.soft, alignItems: "center", justifyContent: "center" },
  status: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 8, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  specs: { flexDirection: "row", gap: 8 },
  spec: { flex: 1, minWidth: 0, gap: 4, padding: 12, borderRadius: 18, backgroundColor: colors.soft },
  caption: { fontSize: 12, color: colors.muted, marginTop: 4 },
  value: { fontSize: 16, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  unit: { fontSize: 11, fontWeight: "500", color: colors.muted },
  connector: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1.5, borderRadius: 18 },
  connectorBadge: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  connectorNumber: { fontSize: 17, fontWeight: "800" },
  connectorName: { fontSize: 15, fontWeight: "700", color: colors.text },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  action: { minWidth: 140, flexGrow: 1, flexBasis: "44%" },
  demo: { fontSize: 12, lineHeight: 18, color: colors.muted },
  listItem: { padding: 14, borderRadius: 22, backgroundColor: colors.surface, gap: 12,
    shadowColor: colors.shadow, shadowOpacity: .06, shadowRadius: 16, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  listRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  listIcon: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  listIconCore: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  listBolt: { fontSize: 20, fontWeight: "800", color: "#ffffff" },
  listName: { fontSize: 16, fontWeight: "700", letterSpacing: -.2, color: colors.text },
  listMeta: { fontSize: 13, lineHeight: 18, color: colors.muted },
  distance: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: colors.soft, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  listDistance: { fontSize: 12, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  segments: { flexDirection: "row", gap: 4 },
  segment: { flex: 1, height: 5, borderRadius: 3 },
  listFoot: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  listStatus: { fontSize: 13, fontWeight: "700", flexGrow: 1, flexShrink: 1 },
  listSpec: { fontSize: 12, fontWeight: "600", color: colors.text, backgroundColor: colors.soft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden", fontVariant: ["tabular-nums"] },
}));
