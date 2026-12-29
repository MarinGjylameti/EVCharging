import { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import type { Station, StationCharging, User } from "../../contracts/account";
import type { Audit, Price } from "../../contracts/operations";
import { allowedSections, auditActionLabel, query, sections, useResource, type OperatorProps, type Section } from "./operations";
import { Button, Card, ChoiceField, Chip, Notice, Screen, Skeleton, useUI } from "./ui";
import { StationsScreen } from "./StationsScreen";
import { ChargingDiagnostics } from "./ChargingDiagnostics";
import { ChargingProgressCard } from "./ChargingProgressCard";
import { Analytics, Sessions, Logs } from "./OperationsReports";
import { Management } from "./Management";
import { useForegroundPoll } from "./use-foreground-poll";
import type { MapSession } from "./map-camera";
import { messages } from "./i18n";

export function OperationsScreen({ user, token, sessions }: { user: User; token: string; sessions: boolean }) {
  const [section, setSection] = useState<Section>("analytics");
  const { styles, colors } = useUI();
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
  if (section === "analytics") return <Screen language={user.language}>
    <Text accessibilityRole="header" style={styles.title}>{sq ? "Rrjeti" : "Network"}</Text>
    <View style={styles.wrap}>{allowed.slice(1).map(key =>
      <Pressable key={key} accessibilityRole="button" onPress={() => setSection(key)}
        style={({ pressed }) => ({ padding: 12, backgroundColor: pressed ? colors.soft : colors.surface, flexGrow: 1, flexBasis: "45%", minHeight: 48, borderRadius: 12, flexDirection: "row", alignItems: "center" })}>
        <Text style={[styles.label, { flex: 1 }]}>{sections[key][sq ? 0 : 1]}</Text>
        <Text style={{ color: colors.green, fontSize: 20 }}>›</Text>
      </Pressable>)}</View>
    <Analytics {...props}/>
  </Screen>;
  return <View style={{ flex: 1 }}>
    <Pressable accessibilityRole="button" onPress={() => setSection("analytics")}
      accessibilityLabel={sq ? "Kthehu te paneli" : "Back to dashboard"} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 16 }}>
      <Text style={[styles.label, { fontSize: 17 }]}>‹  {sections[section][sq ? 0 : 1]}</Text>
    </Pressable>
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
  if (target) return <Screen language={language}>
    <Button secondary title={sq ? "‹ Harta" : "‹ Map"} onPress={() => setTarget(undefined)}/>
    <Monitor token={token} language={language} {...target} onSelect={connector => setTarget({ ...target, connector })}/>
  </Screen>;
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
  const { styles } = useUI();
  const sq = language === "sq";
  const [now, setNow] = useState(Date.now());
  const { data, error, reload } = useResource<StationCharging>(token, "/admin/stations/" + id + "/charging?connector=" + connector, language, 5000);
  useForegroundPoll(async () => setNow(Date.now()), 1000, !!data?.session);
  return <>
    {error && <><Notice text={error}/><Button title={messages[language].retry} onPress={() => void reload()}/></>}
    {data ? <>
      <Text style={styles.title}>{data.station.name}</Text>
      <Text style={styles.body}>{data.deviceConnected ? (sq ? "E lidhur" : "Connected") : (sq ? "E shkëputur" : "Disconnected")} · {data.connector?.deviceStatus ?? data.connector?.status ?? "—"}</Text>
      <View style={styles.wrap}>{Array.from({length:data.station.connectorCount}, (_, i) =>
        <Chip key={i} selected={i+1 === connector} title={(sq ? "Lidhësi " : "Connector ") + (i+1)} onPress={() => onSelect(i+1)}/>)}</View>
      <Text style={styles.label}>{[data.driverName, data.driverEmail].filter(Boolean).join(" · ")}</Text>
      {data.session ? <ChargingProgressCard session={data.session} language={language} now={now} stale={!!error}/> :
        <Text style={styles.body}>{sq ? "Pa seancë" : "No session"}</Text>}
      {!error && <ChargingDiagnostics view={data} language={language}/>}
    </> : !error && <Skeleton/>}
  </>;
}

function Records({ token, language, section }: OperatorProps & { section: "prices" | "audit" }) {
  const [stationId, setStationId] = useState("");
  const stations = useResource<Station[]>(token, "/admin/stations", language);
  const { data, error, reload } = useResource<(Audit | Price)[]>(token, "/admin/" + section + query({ stationId }), language);
  const { styles } = useUI();
  const sq = language === "sq";
  return <Screen language={language} refresh={reload}>
    <ChoiceField language={language} label={sq ? "Pika" : "Station"} value={stationId} onChange={setStationId}
      options={[{value:"", label:sq ? "Të gjitha" : "All"}, ...(stations.data ?? []).map(item => ({value:item.id,label:item.name}))]}/>
    <Notice text={error || stations.error || ""}/>
    {!data && !error && <Skeleton/>}
    {data?.length === 0 && <Text style={styles.body}>{sq ? "Pa regjistrime" : "No records"}</Text>}
    {data?.map(item => <Card key={item.id}>
      {"action" in item ? <>
        <Text style={styles.label}>{auditActionLabel(item.action, language)} · {item.resourceName ?? stations.data?.find(station => station.id === item.entityId)?.name ?? item.entityId}</Text>
        <Text style={styles.body}>{item.actorRole} · {item.actorName ?? item.actorId}</Text>
        {item.changesJson && <Text selectable style={styles.body}>{item.changesJson}</Text>}
      </> : <>
        <Text style={styles.label}>{stations.data?.find(s => s.id === item.stationId)?.name ?? item.stationId}</Text>
        <Text style={styles.metric}>{item.previousPrice ?? "—"} → {item.pricePerKWh} {item.currency}/kWh</Text>
        <Text style={styles.body}>{item.reason} · {item.actorId}</Text>
      </>}
      <Text style={styles.body}>{new Date(item.recordedAt).toLocaleString(sq ? "sq-AL" : "en-GB")}</Text>
    </Card>)}
  </Screen>;
}
