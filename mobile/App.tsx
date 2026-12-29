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
import { ProfileScreen } from "./src/ProfileScreen";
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
import { Brand, Button, Notice, Screen, useUI } from "./src/ui";
import { ThemeProvider } from "./src/theme";
import { FullWorkspace } from "./src/FullWorkspace";
import { workspaceOrigin } from "./src/workspace-config";

type Tab = "stations" | "history" | "profile" | "notifications" | "settings";
type ChargingTarget = { stationId: string; connector: number; expectedDeviceIdentity?: string };
const fullWorkspaceOrigin = workspaceOrigin(process.env.EXPO_PUBLIC_ACCOUNT_DELETION_URL);

function AppContent() {
  const { colors, styles } = useUI();
  const [language, setLanguage] = useState<Language>("sq");
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [expiresAt, setExpiresAt] = useState("");
  const [tab, setTab] = useState<Tab>("stations");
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
    mapSession.current = {};
    tokenRef.current = null; userRef.current = null; loaderRef.current!.setSession(null);
    setToken(null); setUser(null); setExpiresAt(""); setData(emptyDriverData());
    setTab("stations"); setChargingTarget(null); setError(reason);
    setNetworkStale(false);
    await clearSession();
  }, []);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const current = tokenRef.current;
    try { await loaderRef.current!.refresh(signal); }
    catch (failure) {
      if (current !== tokenRef.current) return;
      setNetworkStale(true);
      if (failure instanceof Error && failure.message === "administratorAccount") { await expire("administratorAccount"); return; }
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
      if (tokenRef.current) { setTab("notifications"); setChargingTarget(null); void refresh().catch(() => {}); }
      else pendingNotification.current = true;
    };
    const received = Notifications.addNotificationReceivedListener(() => { void refresh().catch(() => {}); });
    const response = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync().then(value => { if (value) { open(); void Notifications.clearLastNotificationResponseAsync(); } }).catch(() => {});
    return () => { received.remove(); response.remove(); };
  }, [refresh]);
  useEffect(() => {
    if (user && pendingNotification.current) { pendingNotification.current = false; setTab("notifications"); }
  }, [user]);
  useEffect(() => {
    if (user?.pushEnabled && token) void registerPush(token, false).catch(failure => {
      if (tokenRef.current === token) setError(failure instanceof Error ? failure.message : "genericError");
    });
  }, [user?.pushEnabled, token]);
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stationId) { setChargingTarget(null); return true; }
      if (tab === "settings" || tab === "notifications") { setTab("profile"); return true; }
      if (tab !== "stations") { setTab("stations"); return true; }
      return false;
    });
    return () => back.remove();
  }, [stationId, tab]);
  const onOpenWorkspace = fullWorkspaceOrigin ? () => setWorkspaceOpen(true) : undefined;
  const workspace = workspaceOpen && fullWorkspaceOrigin
    ? <FullWorkspace origin={fullWorkspaceOrigin} language={language} onClose={() => setWorkspaceOpen(false)}/>
    : null;
  async function login(auth: AuthResult) {
    if (auth.user.role !== "DRIVER") {
      await request("/auth/logout", auth.accessToken, "POST").catch(() => {});
      if (onOpenWorkspace) { onOpenWorkspace(); return; }
      throw new Error("administratorAccount");
    }
    await saveSession({ token: auth.accessToken, expiresAt: auth.expiresAt });
    tokenRef.current = auth.accessToken; loaderRef.current!.setSession(auth.accessToken);
    setToken(auth.accessToken); setExpiresAt(auth.expiresAt); updateUser(auth.user); setError("");
    setTab("stations"); setChargingTarget(null); setData(emptyDriverData());
    setNetworkStale(false);
    void refresh().catch(failure => { if (auth.accessToken === tokenRef.current) setError(failure instanceof Error ? failure.message : "genericError"); });
  }
  if (loading) return <View style={[styles.content, { justifyContent: "center" }]}><Brand/><ActivityIndicator color={colors.green}/><Text accessibilityLiveRegion="polite" style={styles.body}>{warming ? t.warming : t.loading}</Text></View>;
  if (!user && token) return <Screen><Brand/><Notice text={errorText(new Error(error), language)}/><Button title={t.retry} onPress={() => void boot()}/><Button title={t.logout} secondary onPress={() => void expire().catch(() => setError("genericError"))}/></Screen>;
  if (!user || !token) return <View style={{ flex: 1 }}>{error && <View style={{ paddingHorizontal: 20 }}><Notice text={errorText(new Error(error), language)}/></View>}<AuthScreen language={language} setLanguage={setLanguage} onAuthenticated={login} onOpenWorkspace={onOpenWorkspace}/>{workspace}</View>;
  const section = !stationId && (tab === "stations" || tab === "notifications") ? data.sections[tab] : null;
  const sectionError = section?.error ? errorText(new Error(section.error), language) : "";
  const retry = () => void refresh().catch(failure => setError(failure instanceof Error ? failure.message : "genericError"));
  function openStation(id: string, connector: number, expectedDeviceIdentity?: string) {
    if (tokenRef.current === token) setChargingTarget({ stationId: id, connector, expectedDeviceIdentity });
  }
  return <View style={{ flex: 1 }}>
    <View style={{ backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <View style={[styles.row, { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 20, paddingVertical: 4, flexWrap: "wrap", columnGap: 12, rowGap: 0 }]}>
        <Brand/>
        <Pressable accessibilityRole="button" onPress={() => { setChargingTarget(null); setTab("notifications"); }} style={{ minHeight: 44, paddingVertical: 8, justifyContent: "center" }}><Text style={styles.label}>{t.notifications} · {data.sections.notifications.loaded ? data.notifications.length : "—"}</Text></Pressable>
      </View>
    </View>
    {error ? <View style={{ paddingHorizontal: 20 }}><Notice text={errorText(new Error(error), language)}/></View> : null}
    {section?.loaded && sectionError ? <View style={{ paddingHorizontal: 20 }}><Notice text={`${sectionError} ${language === "sq" ? "Po shfaqen të dhënat e fundit të ngarkuara." : "Showing the last loaded data."}`}/><Button title={t.retry} secondary onPress={retry}/></View> : null}
    {section && !section.loaded ? <Screen language={language}>{section.pending && <ActivityIndicator color={colors.green}/>}<Notice text={sectionError}/>{!sectionError && <Text style={styles.body}>{t.loading}</Text>}<Button title={t.retry} secondary onPress={retry}/></Screen> :
      chargingTarget ? <StationChargingScreen key={`${token}:${chargingTarget.stationId}:${chargingConnector}`}
        stationId={chargingTarget.stationId} token={token} language={language}
        initialConnector={chargingConnector} expectedDeviceIdentity={chargingTarget.expectedDeviceIdentity}
        onConnectorChange={connector => setChargingTarget(current => current === chargingTarget ? { ...current, connector } : current)}
        onSessionEnded={sessionEnded} onOpenConnection={openStation}
        onBack={() => setChargingTarget(null)} onOpenProfile={() => { setChargingTarget(null); setTab("profile"); }}/> :
      tab === "stations" ? <StationsScreen stations={data.stations} stale={networkStale || !!data.sections.stations.error} language={language} refresh={refresh} mapSession={mapSession.current} onSelect={openStation}
        scanAction={<ScanToCharge key={token} token={token} stations={data.stations} language={language} onOpenStation={openStation}/>}/> :
      tab === "history" ? <HistoryScreen key={token} token={token} language={language}/> :
      tab === "profile" ? <Screen language={language}>
        <View style={styles.hero}>
          <Text accessibilityRole="header" style={styles.heroTitle}>{t.overview}</Text>
          <Text style={styles.heroBody}>{user.firstName} {user.lastName}</Text>
          <View style={{ alignSelf: "flex-start" }}><Button title={t.settings} tone="accent" onPress={() => setTab("settings")}/></View>
        </View>
        <ProfileScreen key={user.id} user={user} token={token} onUpdate={updateUser} language={language}/>
      </Screen> :
      tab === "settings" ? <SettingsScreen user={user} token={token} onUpdate={updateUser} onExpired={() => expire("passwordChanged")} onDeleted={() => expire()} onBack={() => setTab("profile")} onOpenWorkspace={onOpenWorkspace} refresh={refresh} onLogout={async () => { try { await request("/auth/logout", token, "POST"); } finally { await expire(); } }}/> :
      <NotificationsScreen notifications={data.notifications} language={language} refresh={refresh}/>}
    <ActiveChargingShortcut sessions={data.sessions} language={language} currentStationId={stationId} currentConnector={chargingConnector} stale={networkStale || !data.sections.sessions.loaded || !!data.sections.sessions.error}
      onOpen={session => { openStation(session.stationId, session.connectorId); setTab("stations"); }}/>
    <BottomNavigation active={tab === "settings" || tab === "notifications" ? "profile" : tab} language={language}
      onSelect={value => { setChargingTarget(null); setTab(value); }}/>
    {workspace}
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
