import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { Language, StationCharging } from "../../contracts/account";
import { request } from "./api";
import { isStationId } from "./config";
import { messages, errorText } from "./i18n";
import { connectorState, ownChargingSession, stationState } from "./station-data";
import { useForegroundPoll } from "./use-foreground-poll";
import { Button, Card, Chip, Notice, Screen, colors, styles } from "./ui";
import { ChargingProgressCard } from "./ChargingProgressCard";
import { blockingConnection, blockingConnectionGuidance, chargingGuidance } from "../../shared/charging-guidance";

export function StationChargingScreen({ stationId, token, language, onBack, onOpenProfile, initialConnector = 1, onConnectorChange, onSessionEnded, onOpenConnection }: { stationId: string; token: string; language: Language; onBack: () => void; onOpenProfile: () => void; initialConnector?: number; onConnectorChange?: (connector: number) => void; onSessionEnded?: (id: string) => void; onOpenConnection?: (stationId: string, connector: number) => void }) {
  const sq = language === "sq", t = messages[language];
  const [snapshot, setSnapshot] = useState<StationCharging | null>(null);
  const [connector, setConnector] = useState(() => Number.isInteger(initialConnector) && initialConnector > 0 ? initialConnector : 1);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(true);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const mounted = useRef(true), mutation = useRef(0), readRevision = useRef(0), busyRef = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const activeFlow = !!snapshot?.remoteStartPending || !!snapshot?.connectionRequest || !!snapshot?.blockingConnection || !!snapshot?.session && !snapshot.session.stoppedAt;
  const idleOffline = !!snapshot && snapshot.deviceConnected === false && !activeFlow && !stale;
  const pollSeconds = idleOffline ? 30 : 5;
  useForegroundPoll(async () => { setNow(Date.now()); }, 1000, activeFlow, `${stationId}:${connector}`);
  async function refresh(signal?: AbortSignal) {
    if (!isStationId(stationId)) { setError("configuration"); return; }
    const epoch = mutation.current;
    const revision = ++readRevision.current;
    try {
      const value = await request<StationCharging>(`/driver/stations/${stationId}/charging?connector=${connector}`, token, "GET", undefined, signal);
      if (mounted.current && !signal?.aborted && epoch === mutation.current && revision === readRevision.current) {
        setSnapshot(value); setStale(false); setError("");
        const personal = ownChargingSession(value, connector);
        if (personal?.stoppedAt) onSessionEnded?.(personal.id);
      }
    } catch (failure) {
      if (mounted.current && !signal?.aborted && epoch === mutation.current && revision === readRevision.current) { setStale(true); setError(failure instanceof Error ? failure.message : "genericError"); }
      if (!signal?.aborted) throw failure;
    }
  }
  useForegroundPoll(refresh, pollSeconds * 1000, true, `${stationId}:${connector}`);
  async function connect(cancel: boolean) {
    if (busyRef.current || !snapshot?.canConnect || connector !== 1 || !cancel && blockingConnection(snapshot, Date.now())) return;
    busyRef.current = true; mutation.current++; setBusy(true); setError("");
    try {
      const value = await request<StationCharging>(`/driver/stations/${stationId}/${cancel ? "cancel" : "connect"}`, token, "POST");
      mutation.current++;
      if (mounted.current) { setSnapshot(value); setStale(false); }
    } catch (failure) {
      mutation.current++;
      if (failure instanceof Error && failure.message === "driver_already_connected") {
        // A request made on another device may have appeared since our last poll.
        await refresh().catch(() => {});
      }
      if (mounted.current) setError(failure instanceof Error ? failure.message : "genericError");
    } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  }
  function selectConnector(number: number) {
    if (number === connector || busyRef.current) return;
    mutation.current++;
    setConnector(number);
    setSnapshot(null);
    setStale(true);
    onConnectorChange?.(number);
  }
  const session = snapshot ? ownChargingSession(snapshot, connector) : null;
  const shownSession = snapshot?.remoteStartPending && session?.stoppedAt ? null : session;
  const waiting = snapshot?.connectionRequest;
  const waitingExpired = waiting && now >= Date.parse(waiting.expiresAt);
  const blocker = snapshot ? blockingConnection(snapshot, now) : null;
  const blockerGuidance = blocker ? blockingConnectionGuidance(blocker.state, language) : null;
  const guidance = snapshot && !blocker ? chargingGuidance(snapshot, language, stale) : null;
  const canStart = !!snapshot && !stale && !blocker && !snapshot.station.isDemo && snapshot.deviceConnected
    && !snapshot.inUse && !snapshot.remoteStartPending && (!session || !!session.stoppedAt)
    && snapshot.station.status !== "Maintenance" && snapshot.station.status !== "OutOfService"
    && snapshot.connector?.deviceStatus !== "Faulted" && snapshot.connector?.deviceStatus !== "Unavailable"
    && (snapshot.connector?.status === "Available" || snapshot.connector?.status === "Connecting");

  async function start() {
    if (!canStart || busyRef.current) return;
    busyRef.current = true; mutation.current++; setBusy(true); setError("");
    try {
      await request(`/driver/stations/${stationId}/connectors/${connector}/start`, token, "POST");
      mutation.current++;
      if (mounted.current) setSnapshot(current => current && { ...current, remoteStartPending: true });
      await refresh().catch(() => {});
    } catch (failure) {
      mutation.current++;
      if (mounted.current) {
        const code = failure instanceof Error ? failure.message : "genericError";
        setError(code === "service_unavailable" ? "start_unconfirmed" : code);
      }
    } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  }
  return <Screen language={language} refresh={() => refresh()}>
    <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Kthehu te pikat" : "Back to stations"} onPress={onBack}
      style={({ pressed }) => ({ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingVertical: 8, paddingRight: 14, opacity: pressed ? .6 : 1 })}>
      <Text accessible={false} style={{ color: colors.green, fontSize: 23 }}>←</Text>
      <Text style={{ color: colors.green, fontSize: 15, fontWeight: "600" }}>{sq ? "Pikat" : "Stations"}</Text>
    </Pressable>
    <Notice text={error ? errorText(new Error(error), language) : ""}/>
    {!snapshot ? <Card>{!error && <ActivityIndicator color={colors.green}/>}<Text style={styles.body}>{error ? (sq ? "Pika nuk u ngarkua. Provo përsëri ose kthehu te lista." : "The station could not be loaded. Try again or return to the list.") : t.loading}</Text><Button title={t.retry} secondary onPress={() => void refresh().catch(() => {})}/></Card> : <>
      <Text style={styles.title}>{snapshot.station.name}</Text><Text style={styles.body}>{snapshot.station.address} · {snapshot.station.city}</Text>
      <Text style={styles.tag}>{stale ? (sq ? "Në pritje të përditësimit" : "Waiting for an update") : (sq ? `Përditësohet çdo ${pollSeconds} sekonda` : `Updates every ${pollSeconds} seconds`)}</Text>
      {blocker && blockerGuidance && <Card>
        <Text accessibilityRole="header" style={[styles.label, { fontSize: 18 }]}>{blockerGuidance.title}</Text>
        <Text style={styles.label}>{blocker.stationName} · {sq ? "Lidhësi" : "Connector"} {blocker.connectorId}</Text>
        <Text style={styles.body}>{blockerGuidance.body}</Text>
        {onOpenConnection && <Button title={blockerGuidance.action} onPress={() => onOpenConnection(blocker.stationId, blocker.connectorId)}/>}
      </Card>}
      {snapshot.station.connectorCount > 1 && <View style={styles.wrap}>{Array.from({ length: snapshot.station.connectorCount }, (_, index) => {
        const number = index + 1;
        const status = !stale && snapshot.station.connectors?.length ? ` · ${connectorState(snapshot.station, number, language).text}` : "";
        return <Chip key={number} disabled={busy} title={`${sq ? "Lidhësi" : "Connector"} ${number}${status}`}
          selected={connector === number} onPress={() => selectConnector(number)}/>;
      })}</View>}
      {shownSession && <ChargingProgressCard session={shownSession} language={language} now={now} stale={stale} onOpenProfile={onOpenProfile}/>}
      {canStart ? <Card>
        <Text style={styles.body}>{sq ? "Lidh makinën te ky lidhës përpara se të nisësh karikimin." : "Plug your vehicle into this connector before starting."}</Text>
        <Button title={busy ? t.working : sq ? "Nis karikimin" : "Start charging"} disabled={busy} onPress={() => void start()}/>
      </Card> : !shownSession && guidance && <Card><Text accessibilityRole="header" style={[styles.label, { fontSize: 18 }]}>{snapshot.canConnect && waiting ? (waitingExpired ? (sq ? "Koha e pritjes përfundoi" : "Waiting time expired") : (sq ? "Në pritje të nisjes nga karikuesi" : "Waiting for the charger to start")) : guidance.title}</Text><Text style={styles.body}>{snapshot.canConnect ? (sq ? "Seanca shfaqet kur pajisja konfirmon nisjen e karikimit." : "Your session appears when the charger confirms the start.") : guidance.body}</Text>{!snapshot.canConnect && guidance.steps.map((step, index) => <View key={step} style={[styles.row, { justifyContent: "flex-start", alignItems: "flex-start" }]}><Text style={styles.tag}>{index + 1}</Text><Text style={[styles.body, { flex: 1 }]}>{step}</Text></View>)}</Card>}
      <Card>
        {!stale && <Text style={styles.label}>{snapshot.station.isDemo
          ? stationState(snapshot.station.status, language).text
          : `${sq ? "Lidhësi" : "Connector"} ${connector} · ${connectorState(snapshot.station, connector, language).text}`}</Text>}
        <Text style={styles.body}>{snapshot.station.connectorType} · {snapshot.station.powerKW} kW</Text>
        <Text style={styles.body}>{session?.unitPricePerKWh ?? snapshot.station.pricePerKWh} {session?.currency ?? snapshot.station.currency} / kWh</Text>
        {snapshot.station.isDemo && <Text style={styles.tag}>{t.demoHistory}</Text>}
      </Card>
      {snapshot.canConnect && !blocker && connector === 1 && !snapshot.inUse && (!session || session.stoppedAt) && <Button title={busy ? t.working : waiting && !waitingExpired ? (sq ? "Anulo pritjen" : "Cancel waiting") : (sq ? "Përgatit lidhjen me pikën" : "Prepare charger connection")} disabled={busy || stale} onPress={() => void connect(!!waiting && !waitingExpired)}/>}
    </>}
  </Screen>;
}
