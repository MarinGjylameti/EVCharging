import { useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { Language } from "../../contracts/account";
import { readForegroundLocation } from "./map-location";
import { workspaceBrowserScript, workspaceNavigation, workspaceRequest } from "./workspace-config";
import { Button, useUI, themedStyles } from "./ui";

export function FullWorkspace({ origin, language, onClose }: { origin: string; language: Language; onClose: () => void }) {
  const { styles, colors, scheme } = useUI();
  const panel = panelStyles[scheme];
  const sq = language === "sq";
  const startPage = `${origin}/dashboard`;
  // WebView 14 defaults its additional props to undefined, which collapses the prop intersection to never.
  const view = useRef<WebView<unknown>>(null);
  const cursor = useRef({ url: startPage, canGoBack: false });
  const sharing = useRef(false);
  const locating = useRef<ReturnType<typeof readForegroundLocation> | null>(null);
  const [page, setPage] = useState({ loading: true, failed: false, canGoBack: false });
  const [instance, setInstance] = useState(0);
  const title = sq ? "Paneli i plotë" : "Full workspace";
  const browserScript = workspaceBrowserScript(origin);

  function goBack() {
    if (cursor.current.canGoBack && !page.failed) view.current?.goBack();
    else onClose();
  }

  function retry() {
    cursor.current = { url: startPage, canGoBack: false };
    setPage({ loading: true, failed: false, canGoBack: false });
    setInstance(current => current + 1);
  }

  function fail() { setPage(current => ({ ...current, loading: false, failed: true })); }

  function openExternal(value: string) {
    void Linking.openURL(value).catch(() => Alert.alert(sq ? "Lidhja nuk u hap." : "Could not open the link."));
  }

  async function handleMessage(url: string, data: string) {
    const request = workspaceRequest(url, origin, data);
    if (!request) return;
    if (request.type === "location") {
      const workspace = view.current;
      const pending = locating.current ??= readForegroundLocation();
      const point = await pending;
      if (locating.current === pending) locating.current = null;
      if (view.current === workspace && workspaceNavigation(cursor.current.url, origin) === "workspace") {
        const detail = JSON.stringify({ id: request.id, point });
        workspace?.injectJavaScript(`if (location.origin === ${JSON.stringify(origin)}) window.dispatchEvent(new CustomEvent("greencharge:location", { detail: ${detail} })); true;`);
      }
      return;
    }
    if (sharing.current) return;
    sharing.current = true;
    try {
      if (!await Sharing.isAvailableAsync()) throw new Error("Sharing unavailable");
      const file = new File(Paths.cache, request.name);
      file.write(request.content);
      await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: sq ? "Ruaj ose ndaj raportin" : "Save or share report" });
    } catch {
      Alert.alert(sq ? "Raporti nuk u hap për shpërndarje." : "Could not open the report for sharing.");
    } finally { sharing.current = false; }
  }

  return <Modal visible animationType="slide" onRequestClose={goBack}>
    <SafeAreaProvider><SafeAreaView style={panel.safeArea}>
      <StatusBar barStyle="light-content"/>
      <View style={panel.header}>
        {page.canGoBack && !page.failed && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Kthehu pas" : "Go back"}
          style={panel.action} onPress={goBack}><Text style={panel.icon}>‹</Text></Pressable>}
        <Text accessibilityRole="header" style={panel.title}>{title}</Text>
        <Pressable accessibilityRole="button" style={panel.action} onPress={onClose}>
          <Text style={panel.close}>{sq ? "Mbyll" : "Close"}</Text>
        </Pressable>
      </View>
      <View style={styles.screen}>
        <WebView<unknown> key={instance} ref={view} source={{ uri: startPage }} style={styles.screen}
          originWhitelist={["*"]} incognito mixedContentMode="never" allowFileAccess={false} thirdPartyCookiesEnabled={false}
          injectedJavaScriptBeforeContentLoaded={browserScript} injectedJavaScript={browserScript}
          onShouldStartLoadWithRequest={({ url }) => {
            const action = workspaceNavigation(url, origin);
            if (action === "external") openExternal(url);
            return action === "workspace";
          }}
          onOpenWindow={({ nativeEvent: { targetUrl } }) => {
            const action = workspaceNavigation(targetUrl, origin);
            if (action === "workspace") view.current?.injectJavaScript(`window.location.assign(${JSON.stringify(targetUrl)}); true;`);
            else if (action === "external") openExternal(targetUrl);
          }}
          onNavigationStateChange={state => {
            cursor.current = state;
            setPage(current => ({ ...current, canGoBack: state.canGoBack }));
          }}
          onLoadStart={() => setPage(current => ({ ...current, loading: true, failed: false }))}
          onLoadEnd={() => setPage(current => ({ ...current, loading: false }))}
          onError={fail} onRenderProcessGone={fail} onContentProcessDidTerminate={fail}
          onHttpError={({ nativeEvent }) => {
            if (nativeEvent.statusCode >= 500 && nativeEvent.url === cursor.current.url) fail();
          }}
          onMessage={({ nativeEvent }) => void handleMessage(nativeEvent.url, nativeEvent.data)}/>
        {page.loading && !page.failed && <View pointerEvents="none" style={panel.loading}>
          <ActivityIndicator color={colors.green} accessibilityLabel={sq ? "Po hapet paneli" : "Opening workspace"}/>
        </View>}
        {page.failed && <ScrollView style={panel.failure} contentContainerStyle={panel.failureContent}>
          <Text accessibilityRole="alert" style={styles.title}>{sq ? "Paneli nuk u hap" : "Could not open the workspace"}</Text>
          <Text style={styles.body}>{sq ? "Kontrollo lidhjen dhe provo përsëri." : "Check your connection and try again."}</Text>
          <Button title={sq ? "Provo përsëri" : "Try again"} onPress={retry}/>
        </ScrollView>}
      </View>
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}

const panelStyles = themedStyles(colors => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.strong },
  header: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 54, paddingHorizontal: 14,
    backgroundColor: colors.strong, borderBottomWidth: 3, borderBottomColor: colors.lime },
  title: { flex: 1, color: colors.onStrong, fontSize: 18, fontWeight: "700", paddingVertical: 8 },
  action: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 8 },
  close: { color: colors.lime, fontSize: 14, fontWeight: "700" },
  icon: { color: colors.lime, fontSize: 28 },
  loading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: colors.loadingOverlay },
  failure: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
  failureContent: { flexGrow: 1, justifyContent: "center", gap: 14, padding: 24 },
}));
