import { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import type { Station, StationCharging, User } from "../../contracts/account";
import type { Audit, Price } from "../../contracts/operations";
import { allowedSections, auditActionLabel, query, sections, useResource, type OperatorProps, type Section } from "./operations";
import { Button, ChoiceField, Icon, Notice, Screen, Skeleton, useUI, themedStyles, type IconName } from "./ui";
import { StationsScreen } from "./StationsScreen";
import { ChargingDiagnostics } from "./ChargingDiagnostics";
import { ChargingProgressCard } from "./ChargingProgressCard";
import { Analytics, Sessions, Logs } from "./OperationsReports";
import { Management } from "./Management";
import { useForegroundPoll } from "./use-foreground-poll";
import type { MapSession } from "./map-camera";
import { messages } from "./i18n";
import { BackBar, Pill, Segmented, adminStyles } from "./admin-ui";

const glyphs: Record<Section, IconName> = { analytics: "chart", map: "map", stations: "bolt", locations: "pin", prices: "tag", audit: "list", drivers: "users", administrators: "lock", logs: "pulse" };
const hints: Record<Section, [string, string]> = {
  analytics: ["", ""], map: ["Gjendja live në hartë", "Live status on the map"], stations: ["Pikat, lidhësit, pajisjet", "Stations, connectors, devices"],
  locations: ["Adresat dhe koordinatat", "Addresses and coordinates"], prices: ["Historiku i tarifave", "Tariff history"], audit: ["Kush ndryshoi çfarë", "Who changed what"],
  drivers: ["Llogaritë dhe kartat", "Accounts and cards"], administrators: ["Llogaritë dhe lejet", "Accounts and permissions"], logs: ["Lidhjet OCPP dhe gabimet", "OCPP connections and errors"],
};

export function OperationsScreen({ user, token, sessions }: { user: User; token: string; sessions: boolean }) {
  const [section, setSection] = useState<Section>("analytics");
  const { styles, colors, scheme } = useUI();
  const layout = operationsStyles[scheme];
  const allowed = allowedSections(user.role);
  const props = { language: user.language, token, superadmin: user.role === "SUPERADMIN" };
  const sq = user.language === "sq";
  useEffect(() => {
    if (section === "analytics") return;
    const handler = BackHandler.addEventListener("hardwareBackPress", () => { setSection("analytics"); return true; });
    return () => handler.remove();
  }, [section]);
  if (!allowed.includes(section)) return null;
  if (sessions) return <Sessions {...props}/>;
  if (section === "analytics") return <Analytics {...props}
    header={<View style={layout.header}>
      <Text accessibilityRole="header" style={styles.title}>{sq ? "Rrjeti i karikimit" : "Charging network"}</Text>
    </View>}
    manage={<View style={layout.manage}>
      <Text accessibilityRole="header" style={layout.sectionTitle}>{sq ? "Menaxho" : "Manage"}</Text>
      <View style={layout.tiles}>{allowed.slice(1).map(key => <Pressable key={key} accessibilityRole="button" accessibilityLabel={sections[key][sq ? 0 : 1]}
        accessibilityHint={hints[key][sq ? 0 : 1]} onPress={() => setSection(key)}
        style={({ pressed }) => [layout.tile, pressed && { backgroundColor: colors.soft }]}>
        <View accessible={false} style={layout.tileIcon}><Icon name={glyphs[key]} size={19} color={colors.accentText}/></View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={layout.tileLabel} numberOfLines={2}>{sections[key][sq ? 0 : 1]}</Text>
          <Text style={layout.tileHint} numberOfLines={2}>{hints[key][sq ? 0 : 1]}</Text>
        </View>
      </Pressable>)}</View>
    </View>}/>;
  return <View style={{ flex: 1 }}>
    <BackBar title={sections[section][sq ? 0 : 1]} language={user.language} onBack={() => setSection("analytics")}/>
    {section === "map" ? <OperatorMap {...props}/> :
      section === "logs" ? <Logs {...props}/> :
      section === "audit" || section === "prices" ? <Records {...props} section={section}/> :
      <Management {...props} section={section}/>}
  </View>;
}

function OperatorMap({ token, language }: OperatorProps) {
  const session = useRef<MapSession>({});
  const [target, setTarget] = useState<{ id: string; connector: number }>();
  const map = useResource<Station[]>(token, "/admin/map/stations", language, 10000);
  const sq = language === "sq";
  useEffect(() => {
    if (!target) return;
    const handler = BackHandler.addEventListener("hardwareBackPress", () => { setTarget(undefined); return true; });
    return () => handler.remove();
  }, [target]);
  if (target) return <View style={{ flex: 1 }}>
    <BackBar title={sq ? "Monitorimi" : "Monitor"} language={language} onBack={() => setTarget(undefined)}/>
    <Screen language={language}>
      <Monitor token={token} language={language} {...target} onSelect={connector => setTarget({ ...target, connector })}/>
    </Screen>
  </View>;
  return <>
    {map.error && <Notice text={map.error}/>}
    {map.data ? <StationsScreen language={language} stations={map.data} mapSession={session.current} stale={!!map.error} readOnly
      refresh={map.reload} onSelect={(id, connector) => setTarget({ id, connector })}/> :
      map.error ? <Button title={messages[language].retry} onPress={() => void map.reload()}/> : <Skeleton/>}
  </>;
}

function Monitor({ token, language, id, connector, onSelect }: Pick<OperatorProps, "token" | "language"> & {
  id: string; connector: number; onSelect: (number: number) => void;
}) {
  const { styles, scheme } = useUI();
  const admin = adminStyles[scheme];
  const sq = language === "sq";
  const [now, setNow] = useState(Date.now());
  const { data, error, reload } = useResource<StationCharging>(token, "/admin/stations/" + id + "/charging?connector=" + connector, language, 5000);
  useForegroundPoll(async () => setNow(Date.now()), 1000, !!data?.session);
  return <>
    {error && <><Notice text={error}/><Button title={messages[language].retry} onPress={() => void reload()}/></>}
    {data ? <>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={styles.title}>{data.station.name}</Text>
        <View style={styles.wrap}>
          <Pill text={data.deviceConnected ? (sq ? "E lidhur" : "Connected") : (sq ? "E shkëputur" : "Disconnected")} color={data.deviceConnected ? "#008443" : "#d92d35"}/>
          <Pill text={data.connector?.deviceStatus ?? data.connector?.status ?? "—"} color="#68756e"/>
        </View>
      </View>
      {data.station.connectorCount > 1 && <Segmented label={sq ? "Lidhësi" : "Connector"} value={String(connector)} onChange={value => onSelect(Number(value))}
        options={Array.from({ length: data.station.connectorCount }, (_, index) => [String(index + 1), `${sq ? "Lidhësi" : "Connector"} ${index + 1}`] as [string, string])}/>}
      {(data.driverName || data.driverEmail) && <Text style={admin.meta}>{[data.driverName, data.driverEmail].filter(Boolean).join(" · ")}</Text>}
      {data.session ? <ChargingProgressCard session={data.session} language={language} now={now} stale={!!error}/> :
        <Text style={styles.body}>{sq ? "Pa seancë në këtë lidhës." : "No session on this connector."}</Text>}
      {!error && <ChargingDiagnostics view={data} language={language}/>}
    </> : !error && <Skeleton/>}
  </>;
}

function prettyChanges(value: string) {
  try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
}

function Records({ token, language, section }: OperatorProps & { section: "prices" | "audit" }) {
  const [stationId, setStationId] = useState("");
  const [open, setOpen] = useState("");
  const stations = useResource<Station[]>(token, "/admin/stations", language);
  const { data, error, reload } = useResource<(Audit | Price)[]>(token, "/admin/" + section + query({ stationId }), language);
  const { styles, colors, scheme } = useUI();
  const admin = adminStyles[scheme];
  const sq = language === "sq";
  const when = (value: string) => new Date(value).toLocaleString(sq ? "sq-AL" : "en-GB", { timeZone: "Europe/Tirane", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const stationName = (id: string) => stations.data?.find(station => station.id === id)?.name ?? id;
  return <Screen language={language} refresh={reload}>
    <ChoiceField language={language} label={sq ? "Pika" : "Station"} value={stationId} onChange={setStationId}
      options={[{ value: "", label: sq ? "Të gjitha pikat" : "All stations" }, ...(stations.data ?? []).map(item => ({ value: item.id, label: item.name }))]}/>
    <Notice text={error || stations.error || ""}/>
    {!data && !error && <Skeleton/>}
    {data?.length === 0 && <Text style={styles.body}>{sq ? "Pa regjistrime për këtë filtër." : "No records for this filter."}</Text>}
    {!!data?.length && <Text style={admin.meta}>{sq ? `${data.length} regjistrimet e fundit` : `Latest ${data.length} records`}</Text>}
    {!!data?.length && <View style={admin.group}>{data.map((item, index) => {
      const expanded = open === item.id;
      if ("action" in item) return <View key={item.id} style={index > 0 && admin.divider}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded, disabled: !item.changesJson }} disabled={!item.changesJson}
          onPress={() => setOpen(expanded ? "" : item.id)} style={({ pressed }) => [admin.row, pressed && { opacity: .7 }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={admin.title}>{auditActionLabel(item.action, language)}</Text>
            <Text style={admin.meta} numberOfLines={2}>{item.resourceName ?? stationName(item.entityId)}</Text>
            <Text style={admin.meta}>{item.actorName ?? item.actorId} · {item.actorRole} · {when(item.recordedAt)}</Text>
          </View>
          {item.changesJson ? <Icon name={expanded ? "close" : "chevronDown"} size={16} color={colors.muted}/> : null}
        </Pressable>
        {expanded && item.changesJson && <Text selectable style={[admin.code, { marginBottom: 12 }]}>{prettyChanges(item.changesJson)}</Text>}
      </View>;
      const up = item.previousPrice != null && item.pricePerKWh > item.previousPrice;
      const down = item.previousPrice != null && item.pricePerKWh < item.previousPrice;
      return <View key={item.id} style={[admin.row, index > 0 && admin.divider]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={admin.title} numberOfLines={2}>{stationName(item.stationId)}</Text>
          <Text style={admin.meta} numberOfLines={3}>{item.reason} · {when(item.recordedAt)}</Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 2 }}>
          <Text style={[admin.value, { color: up ? colors.danger : down ? colors.green : colors.text }]}>{up ? "▲ " : down ? "▼ " : ""}{item.pricePerKWh} {item.currency}</Text>
          <Text style={admin.meta}>{sq ? "nga" : "from"} {item.previousPrice ?? "—"}</Text>
        </View>
      </View>;
    })}</View>}
  </Screen>;
}

const operationsStyles = themedStyles(colors => StyleSheet.create({
  header: { gap: 2 },
  manage: { gap: 8 },
  sectionTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { flexGrow: 1, flexBasis: "45%", minHeight: 72, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 22, backgroundColor: colors.surface,
    shadowColor: colors.shadow, shadowOpacity: .05, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  tileIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.soft },
  tileGlyph: { fontSize: 18, fontWeight: "700", color: colors.green },
  tileLabel: { fontSize: 15, fontWeight: "600", color: colors.text },
  tileHint: { fontSize: 12, lineHeight: 16, color: colors.muted },
}));
