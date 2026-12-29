import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, StatusBar, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as Notifications from "expo-notifications";
import type { AuthResult, Language, User } from "../contracts/account";
import { readSession, saveSession, clearSession, request, subscribeSessionExpiry } from "./src/api";
import { createDriverLoader, emptyDriverData } from "./src/driver-data";
import { useForegroundPoll } from "./src/use-foreground-poll";
import { messages, errorText } from "./src/i18n";
import { AuthScreen } from "./src/AuthScreen";
import { OperationsScreen } from "./src/OperationsScreen";
import { SettingsScreen } from "./src/SettingsScreen";
import { StationsScreen } from "./src/StationsScreen";
import { ScanToCharge } from "./src/ScanToCharge";
import { StationChargingScreen } from "./src/StationChargingScreen";
import { ActiveChargingShortcut } from "./src/ActiveChargingShortcut";
import { BottomNavigation } from "./src/BottomNavigation";
import type { MapSession } from "./src/map-camera";
import { HistoryScreen } from "./src/HistoryScreen";
import { NotificationsScreen } from "./src/NotificationsScreen";
import { registerPush, pushAvailable } from "./src/push";
import { waitForMobileApi } from "./src/wait-for-api";
import { Brand, BrandMark, Button, Icon, Notice, Screen, Skeleton, useUI } from "./src/ui";
import { ThemeProvider } from "./src/theme";
type Tab = "stations" | "history" | "profile" | "notifications";
type ChargingTarget = { stationId: string; connector: number; expectedDeviceIdentity?: string };

function AppContent() {
  const { colors, styles } = useUI();
  const [language, setLanguage] = useState<Language>("sq");
  const previous = useRef<Exclude<Tab, "notifications">>("stations");
  const [seen, setSeen] = useState<Set<string> | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [expiresAt, setExpiresAt] = useState("");
  const [tab, setTab] = useState<Tab>("stations");
  const tabRef = useRef<Tab>("stations");
  const [openVehicle, setOpenVehicle] = useState(false);
  const navigate = useCallback((next: Tab) => {
    if (next === "notifications" && tabRef.current !== "notifications") previous.current = tabRef.current;
    tabRef.current = next;
    setTab(next);
    if (next !== "profile") setOpenVehicle(false);
  }, []);
  const [chargingTarget, setChargingTarget] = useState<ChargingTarget | null>(null);
  const stationId = chargingTarget?.stationId ?? null;
  const chargingConnector = chargingTarget?.connector ?? 1;
  const mapSession = useRef<MapSession>({});
  const [loading, setLoading] = useState(true);
  const [warming, setWarming] = useState(false);
  const bootController = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [data, setData] = useState(emptyDriverData);
  const [networkStale, setNetworkStale] = useState(false);
  const t = messages[language];
  const updateUser = useCallback((value: User) => {
    if (userRef.current?.id === value.id && userRef.current.version > value.version) return;
    userRef.current = value; setUser(value); setLanguage(value.language);
  }, []);
  const loaderRef = useRef<ReturnType<typeof createDriverLoader> | null>(null);
  if (!loaderRef.current) loaderRef.current = createDriverLoader(snapshot => {
    updateUser(snapshot.user); setData(snapshot); setLoading(false); setWarming(false); setNetworkStale(false); setError("");
  });
  const sessionEnded = useCallback((id: string) => {
    loaderRef.current!.confirmSessionEnded(id);
    setData(current => current.sessions.some(session => session.id === id) ? { ...current, sessions: current.sessions.filter(session => session.id !== id) } : current);
  }, []);
  const expire = useCallback(async (reason = "") => {
    mapSession.current = {}; setSeen(null); previous.current = "stations"; pendingNotification.current = false;
    tokenRef.current = null; userRef.current = null; loaderRef.current!.setSession(null);
    setToken(null); setUser(null); setExpiresAt(""); setData(emptyDriverData());
    navigate("stations"); setChargingTarget(null); setError(reason);
    setNetworkStale(false);
    await clearSession();
  }, [navigate]);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const current = tokenRef.current;
    try { await loaderRef.current!.refresh(signal); }
    catch (failure) {
      if (current !== tokenRef.current) return;
      setNetworkStale(true);
      if (failure instanceof Error && failure.message === "session_expired") { await expire("session_expired"); return; }
      throw failure;
    }
  }, [expire]);
  const boot = useCallback(async () => {
    if (bootController.current) return;
    const controller = new AbortController(); bootController.current = controller;
    setLoading(true); setWarming(false); setError("");
    try {
      const stored = await readSession();
      if (controller.signal.aborted) return;
      tokenRef.current = stored?.token ?? null; setToken(stored?.token ?? null); setExpiresAt(stored?.expiresAt ?? "");
      loaderRef.current!.setSession(stored?.token ?? null);
      if (stored) {
        if (!await waitForMobileApi(controller.signal, () => setWarming(true))) throw new Error("service_unavailable");
        // The first authenticated snapshot hides the startup overlay while
        // independent sections continue to load.
        await refresh(controller.signal);
      }
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "genericError"); }
    finally { if (bootController.current === controller) { bootController.current = null; setLoading(false); setWarming(false); } }
  }, [refresh]);
  useEffect(() => { void boot(); return () => { bootController.current?.abort(); bootController.current = null; loaderRef.current!.setSession(null); }; }, [boot]);
  useEffect(() => subscribeSessionExpiry(value => { if (value === tokenRef.current) return expire("session_expired"); }), [expire]);
  useEffect(() => {
    if (!token || !expiresAt) return;
    const timer = setTimeout(() => void expire("session_expired").catch(() => setError("genericError")), Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [token, expiresAt, expire]);
  useForegroundPoll(async signal => { try { await refresh(signal); } catch (failure) { if (!signal.aborted) setError(failure instanceof Error ? failure.message : "genericError"); } }, 15000, !!token && !!user, token ?? "");
  const pendingNotification = useRef(false);
  useEffect(() => {
    if (!pushAvailable) return;
    const open = () => {
      if (tokenRef.current) { navigate("notifications"); void refresh().catch(() => {}); }
      else pendingNotification.current = true;
    };
    const received = Notifications.addNotificationReceivedListener(() => { void refresh().catch(() => {}); });
    const response = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync().then(value => { if (value) { open(); void Notifications.clearLastNotificationResponseAsync(); } }).catch(() => {});
    return () => { received.remove(); response.remove(); };
  }, [navigate, refresh]);
  useEffect(() => {
    if (user && pendingNotification.current) { pendingNotification.current = false; navigate("notifications"); }
  }, [navigate, user]);
  useEffect(() => {
    if (user?.pushEnabled && token) void registerPush(token, false).catch(failure => {
      if (tokenRef.current === token) setError(failure instanceof Error ? failure.message : "genericError");
    });
  }, [user?.pushEnabled, token]);
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (tab === "notifications") { navigate(previous.current); return true; }
      if (stationId) { setChargingTarget(null); return true; }
      if (tab !== "stations") { navigate("stations"); return true; }
      return false;
    });
    return () => back.remove();
  }, [navigate, stationId, tab]);
  useEffect(() => {
    if ((tab === "notifications" || !seen) && data.sections.notifications.loaded) setSeen(new Set(data.notifications.map(n => n.id)));
  }, [tab, data.notifications, data.sections.notifications.loaded]);
  async function login(auth: AuthResult) {
    if (!["DRIVER", "ADMIN", "SUPERADMIN"].includes(auth.user.role)) throw new Error("session_expired");
    await saveSession({ token: auth.accessToken, expiresAt: auth.expiresAt });
    tokenRef.current = auth.accessToken; loaderRef.current!.setSession(auth.accessToken);
    setToken(auth.accessToken); setExpiresAt(auth.expiresAt); updateUser(auth.user); setError("");
    navigate("stations"); setChargingTarget(null); setData(emptyDriverData());
    setNetworkStale(false);
    void refresh().catch(failure => { if (auth.accessToken === tokenRef.current) setError(failure instanceof Error ? failure.message : "genericError"); });
  }
  if (loading) return <View style={[styles.content, { justifyContent: "center" }]}><Brand/><ActivityIndicator color={colors.green}/><Text accessibilityLiveRegion="polite" style={styles.body}>{warming ? t.warming : t.loading}</Text></View>;
  if (!user && token) return <Screen><Brand/><Notice text={errorText(new Error(error), language)}/><Button title={t.retry} onPress={() => void boot()}/><Button title={t.logout} secondary onPress={() => void expire().catch(() => setError("genericError"))}/></Screen>;
  if (!user || !token) return <View style={{ flex: 1 }}>{error && <View style={{ paddingHorizontal: 20 }}><Notice text={errorText(new Error(error), language)}/></View>}<AuthScreen language={language} setLanguage={setLanguage} onAuthenticated={login}/></View>;
  const operator = user.role === "ADMIN" || user.role === "SUPERADMIN";
  const newCount = seen ? data.notifications.filter(n => !seen.has(n.id)).length : 0;
  const section = (tab === "notifications" || !stationId && !operator && tab === "stations") ? data.sections[tab] : null;
  const sectionError = section?.error ? errorText(new Error(section.error), language) : "";
  const retry = () => void refresh().catch(failure => setError(failure instanceof Error ? failure.message : "genericError"));
  function openStation(id: string, connector: number, expectedDeviceIdentity?: string) {
    if (tokenRef.current === token) setChargingTarget({ stationId: id, connector, expectedDeviceIdentity });
  }
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Tirane" }).format(new Date()));
  const greeting = language === "sq" ? (hour < 12 ? "Mirëmëngjes" : hour < 18 ? "Mirëdita" : "Mirëmbrëma") : (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
  return <View style={{ flex: 1 }}>
    <View style={{ backgroundColor: colors.background }}>
      <View style={[styles.row, { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8, gap: 12 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
          <BrandMark size={42}/>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 13, color: colors.muted }}>{greeting}{operator ? ` · ${user.role === "SUPERADMIN" ? "Superadmin" : "Admin"}` : ""}</Text>
            <Text numberOfLines={1} accessibilityRole="header" style={{ fontSize: 19, fontWeight: "700", letterSpacing: -.4, color: colors.text }}>{user.firstName || user.email}</Text>
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={tab === "notifications" ? (language==="sq"?"Mbyll njoftimet":"Close notifications") : t.notifications + (newCount ? " · " + newCount : "")}
          onPress={() => {
            if (tab === "notifications") { navigate(previous.current); return; }
            navigate("notifications");
          }} style={({ pressed }) => ({ width: 46, height: 46, borderRadius: 23, justifyContent: "center", alignItems: "center", backgroundColor: tab === "notifications" ? colors.primary : colors.surface, borderWidth: 1, borderColor: colors.border, opacity: pressed ? .6 : 1 })}>
          <Icon name={tab === "notifications" ? "close" : "bell"} size={21} color={tab === "notifications" ? colors.onPrimary : colors.text}/>
          {tab !== "notifications" && newCount > 0 && <View style={{ position: "absolute", top: -1, right: -1, minWidth: 19, height: 19, paddingHorizontal: 4, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.lime, borderWidth: 2, borderColor: colors.background }}>
            <Text allowFontScaling={false} style={{ fontSize: 10, fontWeight: "800", color: colors.onLime }}>{newCount}</Text>
          </View>}
        </Pressable>
      </View>
    </View>
    {error ? <View style={{ paddingHorizontal: 20 }}><Notice text={errorText(new Error(error), language)}/></View> : null}
    {section?.loaded && sectionError ? <View style={{ paddingHorizontal: 20 }}><Notice text={`${sectionError} ${language === "sq" ? "Po shfaqen të dhënat e fundit të ngarkuara." : "Showing the last loaded data."}`}/><Button title={t.retry} secondary onPress={retry}/></View> : null}
    {section && !section.loaded ? <Screen language={language}>{section.pending && <ActivityIndicator color={colors.green}/>}<Notice text={sectionError}/>{!sectionError ? <Skeleton/> : <Button title={t.retry} secondary onPress={retry}/>}</Screen> :
      operator && (tab === "stations" || tab === "history") ? <OperationsScreen key={`${user.id}:${user.role}:${tab}`} token={token} user={user} sessions={tab === "history"}/> :
      !operator && tab === "stations" && chargingTarget ? <StationChargingScreen key={`${token}:${chargingTarget.stationId}:${chargingConnector}`}
        stationId={chargingTarget.stationId} token={token} language={language}
        canTestSimulator={data.canTestSimulator} capacity={user.batteryCapacityKWh}
        initialConnector={chargingConnector} expectedDeviceIdentity={chargingTarget.expectedDeviceIdentity}
        onConnectorChange={connector => setChargingTarget(current => current === chargingTarget ? { ...current, connector } : current)}
        onSessionEnded={sessionEnded} onOpenConnection={openStation}
        onBack={() => setChargingTarget(null)} onOpenProfile={() => { setChargingTarget(null); setOpenVehicle(true); navigate("profile"); }}/> :
      tab === "stations" ? <StationsScreen stations={data.stations} stale={networkStale || !!data.sections.stations.error} language={language} refresh={refresh} mapSession={mapSession.current} onSelect={openStation}
        scanAction={<ScanToCharge key={token} token={token} stations={data.stations} language={language} onOpenStation={openStation}/>}/> :
      tab === "history" ? <HistoryScreen key={token} token={token} language={language}/> :
      tab === "profile" ? <SettingsScreen key={user.id} user={user} token={token}
        onUpdate={value => { if (tokenRef.current === token && user.id === value.id && user.role === value.role) updateUser(value); }}
        onExpired={() => tokenRef.current === token ? expire("passwordChanged") : Promise.resolve()}
        onDeleted={() => tokenRef.current === token ? expire() : Promise.resolve()}
        openVehicle={openVehicle} refresh={refresh}
        onLogout={async () => { try { await request("/auth/logout", token, "POST"); } finally { if (tokenRef.current === token) await expire(); } }}/> :
      <NotificationsScreen notifications={data.notifications} language={language} refresh={refresh}/>}
    {!operator && <ActiveChargingShortcut sessions={data.sessions} language={language} currentStationId={tab === "stations" ? stationId : null} currentConnector={chargingConnector} stale={networkStale || !data.sections.sessions.loaded || !!data.sections.sessions.error}
      onOpen={session => { openStation(session.stationId, session.connectorId); navigate("stations"); }}/>}
    <BottomNavigation operator={operator} active={tab === "notifications" ? previous.current : tab} language={language}
      onSelect={value => { setChargingTarget(null); navigate(value); }}/>
  </View>;
}
function AppFrame() {
  const { styles, scheme } = useUI();
  return <SafeAreaView style={styles.screen}>
    <StatusBar barStyle={scheme === "dark" ? "light-content" : "dark-content"}/><AppContent/>
  </SafeAreaView>;
}
export default function App() {
  return <SafeAreaProvider><ThemeProvider><AppFrame/></ThemeProvider></SafeAreaProvider>;
}
