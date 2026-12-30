import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, Text, View, type TextInput } from "react-native";
import type { Language, User } from "../../contracts/account";
import type { MapProvider } from "../../shared/map-directions";
import { request } from "./api";
import { registerPush, pushAvailable } from "./push";
import { messages, errorText } from "./i18n";
import { Field, Button, Notice, Card, Icon, Screen, Sheet, useUI, themedStyles, type IconName } from "./ui";
import { usePrivacyPolicy } from "./PrivacyLinks";
import { readMapProvider, saveMapProvider } from "./map-preference";
import { AccountModal, ProfileScreen, type ProfileSection } from "./ProfileScreen";

type Input = ComponentRef<typeof TextInput>;
type Preference = "language" | "appearance" | "navigation";
type Flow = ProfileSection | "password" | "delete" | Preference | null;

export function SettingsScreen({ user, token, onUpdate, onLogout, onExpired, onDeleted, refresh, openVehicle }: { user: User; token: string; onUpdate: (value: User) => void; onLogout: () => Promise<void>; onExpired: () => Promise<void>; onDeleted: () => Promise<void>; refresh: () => Promise<void>; openVehicle?: boolean }) {
  const { colors, styles, scheme, preference, setPreference } = useUI();
  const layout = accountStyles[scheme];
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [flow, setFlow] = useState<Flow>(() => openVehicle && user.role === "DRIVER" ? "vehicle" : null);
  const [flowError, setFlowError] = useState("");
  const [currentPassword, setCurrentPassword] = useState(""), [newPassword, setNewPassword] = useState(""), [confirmation, setConfirmation] = useState("");
  const [deletionPassword, setDeletionPassword] = useState("");
  const [deleteStep, setDeleteStep] = useState<"review" | "confirm">("review");
  const [provider, setProvider] = useState<MapProvider | null>(null);
  const passwordInputs = useRef<(Input | null)[]>([]);
  const policy = usePrivacyPolicy(user.language);
  const sq = user.language === "sq";
  const t = messages[user.language];
  const driver = user.role === "DRIVER";
  const copy = {
    details: sq ? "Llogaria ime" : "My account", personal: sq ? "Profili im" : "My profile", vehicle: sq ? "Automjeti im" : "My vehicle",
    notSet: sq ? "Pa vendosur" : "Not set", navigation: sq ? "Navigimi" : "Navigation",
    preferences: sq ? "Preferencat" : "Preferences", appearance: sq ? "Pamja" : "Appearance", language: sq ? "Gjuha" : "Language",
    privacyGroup: sq ? "Privatësia" : "Privacy", privacy: sq ? "Politika e privatësisë" : "Privacy policy",
    session: sq ? "Sesioni" : "Session", logout: sq ? "Dil nga llogaria" : "Log out",
    deleteAccount: sq ? "Fshi llogarinë" : "Delete account", cancel: sq ? "Anulo" : "Cancel", continue: sq ? "Vazhdo" : "Continue",
    deleteTitle: sq ? "Të fshihet llogaria përgjithmonë?" : "Delete your account permanently?",
    deleteNow: sq ? "Fshi llogarinë përgjithmonë" : "Delete account permanently", deleting: sq ? "Duke fshirë…" : "Deleting…",
    deletePassword: sq ? "Shkruaj fjalëkalimin aktual për të vazhduar." : "Enter your current password to continue.",
    consequences: sq
      ? ["Profili, automjeti dhe hyrja në llogari fshihen përgjithmonë.", "Matjet e karikimit dhe tarifat ruhen pa lidhje me profilin tënd.", "Përfundo më parë çdo karikim aktiv.", "Ky veprim nuk mund të kthehet."]
      : ["Your profile, vehicle and sign-in are removed permanently.", "Charging measurements and tariffs are kept without a link to your profile.", "Finish any active charge first.", "This cannot be undone."],
    deleted: sq ? "Llogaria u fshi" : "Account deleted",
    roles: { DRIVER: t.driver, ADMIN: "Administrator", SUPERADMIN: sq ? "Superadministrator" : "Super administrator" },
  };
  const languages = { sq: "Shqip", en: "English" };
  const themes = { light: sq ? "E çelët" : "Light", dark: sq ? "E errët" : "Dark", auto: "Auto" };
  const maps = { google: "Google Maps", apple: Platform.OS === "android" ? "Apple Maps (web)" : "Apple Maps" };
  useEffect(() => {
    let active = true;
    void readMapProvider().then(value => { if (active) setProvider(value); })
      .catch(() => { if (active) setError("genericError"); });
    return () => { active = false; };
  }, []);
  const initials = `${user.firstName?.trim()?.[0] ?? ""}${user.lastName?.trim()?.[0] ?? ""}`.toUpperCase() || user.email?.[0]?.toUpperCase() || "?";
  const vehicle = [[user.vehicleMake, user.vehicleModel].filter(Boolean).join(" "), user.batteryCapacityKWh ? `${user.batteryCapacityKWh} kWh` : ""].filter(Boolean).join(" · ");
  async function perform(action: () => Promise<void>, reportError = setError) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); reportError("");
    try { await action(); } catch (failure) { reportError(failure instanceof Error ? failure.message : "genericError"); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function update(language: Language, pushEnabled: boolean) {
    if (language === user.language && pushEnabled === user.pushEnabled) return;
    if (pushEnabled && !user.pushEnabled) await registerPush(token, true);
    const updated = await request<User>("/me/settings", token, "PATCH", { language, pushEnabled, version: user.version });
    onUpdate(updated);
    if (user.pushEnabled && !pushEnabled) await request("/me/devices", token, "DELETE");
  }
  function open(next: Exclude<Flow, null>) {
    if (busyRef.current) return;
    setFlowError(""); setDeleteStep("review"); setFlow(next);
  }
  // Closing a protected flow always clears the secrets typed into it.
  function closeFlow() {
    if (busyRef.current) return;
    setCurrentPassword(""); setNewPassword(""); setConfirmation(""); setDeletionPassword("");
    setFlowError(""); setDeleteStep("review"); setFlow(null);
  }
  function changePassword() {
    void perform(async () => {
      if (newPassword.length < 12) throw new Error("invalid_password");
      if (newPassword !== confirmation) throw new Error("passwordMismatch");
      await request("/auth/password", token, "POST", { currentPassword, newPassword });
      setCurrentPassword(""); setNewPassword(""); setConfirmation(""); setFlow(null);
      await onExpired();
    }, setFlowError);
  }
  function deleteAccount() {
    if (!driver || deleteStep !== "confirm" || !deletionPassword) return;
    void perform(async () => {
      try { await request("/auth/delete-account", token, "POST", { currentPassword: deletionPassword }); }
      catch (failure) { setDeleteStep("review"); throw failure; }
      setDeletionPassword("");
      await onDeleted();
      setFlow(null); setDeleteStep("review");
      Alert.alert(copy.deleted);
    }, setFlowError);
  }
  const passwordField = (index: number, label: string, value: string, onChangeText: (value: string) => void, autoComplete: "current-password" | "new-password") =>
    <Field key={label} label={label} value={value} onChangeText={onChangeText} secureTextEntry autoComplete={autoComplete}
      textContentType={autoComplete === "current-password" ? "password" : "newPassword"} maxLength={128} editable={!busy}
      inputRef={input => { passwordInputs.current[index] = input; }} returnKeyType={index < 2 ? "next" : "done"} submitBehavior={index < 2 ? "submit" : "blurAndSubmit"}
      onSubmitEditing={() => { if (index < 2) passwordInputs.current[index + 1]?.focus(); else if (currentPassword && newPassword && confirmation) changePassword(); }}/>;
  const row = (icon: IconName, label: string, onPress: () => void, { value, danger, first, link, chevron = true }: {
    value?: string; danger?: boolean; first?: boolean; link?: boolean; chevron?: boolean;
  } = {}) =>
    <Pressable accessibilityRole={link ? "link" : "button"} accessibilityLabel={value ? `${label}, ${value}` : label} accessibilityState={{ disabled: busy }} disabled={busy} onPress={onPress}
      style={({ pressed }) => [layout.row, !first && layout.divider, pressed && { backgroundColor: colors.soft }]}>
      <Icon name={icon} size={20} color={danger ? colors.danger : colors.accentText}/>
      <Text style={[layout.rowLabel, { flex: 1 }, danger && { color: colors.danger }]}>{label}</Text>
      {value ? <Text style={layout.trailing} numberOfLines={2}>{value}</Text> : null}
      {chevron && <Icon name="chevronRight" size={15} color={colors.muted}/>}
    </Pressable>;
  const section = (title: string, children: ReactNode) => <View style={layout.section}>
    <Text accessibilityRole="header" style={layout.sectionTitle}>{title}</Text>
    <View style={layout.group}>{children}</View>
  </View>;
  const choice = (label: string, selected: boolean, action: () => Promise<void>) =>
    <Pressable key={label} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled: busy }}
      disabled={busy} style={({ pressed }) => [layout.row, layout.divider, pressed && { backgroundColor: colors.soft }]}
      onPress={() => void perform(async () => { if (!selected) await action(); setFlow(null); }, setFlowError)}>
      <Text style={[layout.rowLabel, { flex: 1 }]}>{label}</Text>
      {selected && <Icon name="check" size={20} color={colors.accentText}/>}
    </Pressable>;
  const preferenceTitle = flow === "language" ? copy.language : flow === "appearance" ? copy.appearance : flow === "navigation" ? copy.navigation : null;
  return <Screen language={user.language} refresh={refresh}>
    <Text accessibilityRole="header" style={styles.title}>{t.overview}</Text>
    <View style={layout.summary}>
      <View accessible={false} style={layout.avatar}><Text style={layout.initials}>{initials}</Text></View>
      <View style={layout.rowCopy}>
        <Text style={layout.name}>{`${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email}</Text>
        {user.role && <Text style={layout.role}>{copy.roles[user.role]}</Text>}
        <Text style={layout.profileEmail} numberOfLines={1}>{user.email}</Text>
      </View>
    </View>
    {section(copy.details, <>
      {row("user", copy.personal, () => open("profile"), { first: true })}
      {driver && row("car", copy.vehicle, () => open("vehicle"), { value: vehicle || copy.notSet })}
      {row("lock", t.changePassword, () => open("password"))}
    </>)}
    {section(copy.preferences, <>
      {row("globe", copy.language, () => open("language"), { value: languages[user.language], first: true })}
      {row("contrast", copy.appearance, () => open("appearance"), { value: themes[preference] })}
      <View style={[layout.row, layout.divider]}>
        <Icon name="bell" size={20} color={colors.accentText}/>
        <Text style={[layout.rowLabel, { flex: 1 }]}>{t.notifications}</Text>
        <Text style={layout.trailing}>{!pushAvailable ? (sq ? "Joaktive" : "Unavailable") : user.pushEnabled ? (sq ? "Aktive" : "On") : (sq ? "Joaktive" : "Off")}</Text>
        <Switch accessibilityLabel={t.push} accessibilityHint={pushAvailable ? t.pushHint : sq ? "Njoftimet push nuk janë aktive në këtë version prove." : "Push notifications are not enabled in this preview build."}
          value={pushAvailable && user.pushEnabled} disabled={busy || !pushAvailable} onValueChange={value => void perform(() => update(user.language, value))} trackColor={{ true: colors.green }}/>
      </View>
      {row("navigate", copy.navigation, () => open("navigation"), { value: provider ? maps[provider] : undefined })}
    </>)}
    <Notice text={error ? errorText(new Error(error), user.language) : ""}/>
    {error === "pushDenied" && <Button title={sq ? "Hap cilësimet e telefonit" : "Open phone settings"} secondary onPress={() => void Linking.openSettings().catch(() => setError("genericError"))}/>}
    {section(copy.privacyGroup, <>
      {row("doc", copy.privacy, () => void policy.open(), { first: true, link: true })}
      {driver && row("trash", copy.deleteAccount, () => open("delete"), { danger: true })}
    </>)}
    <Notice text={policy.error}/>
    {section(copy.session, row("logout", copy.logout, () => void perform(onLogout), { first: true, chevron: false, danger: true }))}

    {preferenceTitle && <Sheet language={user.language} onClose={closeFlow}>
      <Text accessibilityRole="header" style={layout.sheetTitle}>{preferenceTitle}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={preferenceTitle} style={layout.group}>
        {flow === "language" && (["sq", "en"] as const).map(value => choice(languages[value], user.language === value, () => update(value, user.pushEnabled)))}
        {flow === "appearance" && (["light", "dark", "auto"] as const).map(value => choice(themes[value], preference === value, () => setPreference(value)))}
        {flow === "navigation" && (["google", "apple"] as const).map(value => choice(maps[value], provider === value, async () => {
          await saveMapProvider(value); setProvider(value);
        }))}
      </View>
      <Notice text={flowError ? errorText(new Error(flowError), user.language) : ""}/>
    </Sheet>}

    {(flow === "profile" || flow === "vehicle") && <ProfileScreen key={`${user.id}:${flow}`} user={user} token={token} language={user.language} section={flow} onUpdate={onUpdate} onClose={() => setFlow(null)}/>}
    {flow === "password" && <AccountModal title={t.changePassword} language={user.language} onClose={closeFlow} closeDisabled={busy}>
      <Card>
        {passwordField(0, t.currentPassword, currentPassword, setCurrentPassword, "current-password")}
        {passwordField(1, t.newPassword, newPassword, setNewPassword, "new-password")}
        {passwordField(2, t.confirmPassword, confirmation, setConfirmation, "new-password")}
        <Text style={layout.hint}>{t.passwordHint}</Text>
      </Card>
      <Notice text={flowError ? errorText(new Error(flowError), user.language) : ""}/>
      <Button title={busy ? t.working : t.changePassword} disabled={busy || !currentPassword || !newPassword || !confirmation} onPress={changePassword}/>
      <Button title={copy.cancel} secondary disabled={busy} onPress={closeFlow}/>
    </AccountModal>}
    {flow === "delete" && driver && <AccountModal title={copy.deleteAccount} language={user.language} onClose={closeFlow} closeDisabled={busy}>
      {deleteStep === "review" ? <>
        <Card>
          {copy.consequences.map(line => <View key={line} style={layout.bullet}><Text accessible={false} style={layout.bulletMark}>•</Text><Text style={[layout.rowValue, { flex: 1, color: colors.text }]}>{line}</Text></View>)}
        </Card>
        <Card>
          <Text style={layout.rowValue}>{copy.deletePassword}</Text>
          <Field label={t.currentPassword} value={deletionPassword} onChangeText={setDeletionPassword} secureTextEntry autoComplete="current-password" textContentType="password"
            maxLength={128} editable={!busy} returnKeyType="done" submitBehavior="blurAndSubmit"/>
        </Card>
        <Notice text={flowError ? errorText(new Error(flowError), user.language) : ""}/>
        <Button title={copy.continue} tone="danger" disabled={busy || !deletionPassword} onPress={() => { setFlowError(""); setDeleteStep("confirm"); }}/>
        <Button title={copy.cancel} secondary disabled={busy} onPress={closeFlow}/>
      </> : <>
        <Card>
          <Text accessibilityRole="alert" style={layout.sectionTitle}>{copy.deleteTitle}</Text>
          <Text style={layout.rowValue}>{user.email}</Text>
          <Text style={[layout.rowValue, { color: colors.danger }]}>{copy.consequences[3]}</Text>
        </Card>
        <Notice text={flowError ? errorText(new Error(flowError), user.language) : ""}/>
        <Button title={busy ? copy.deleting : copy.deleteNow} tone="danger" disabled={busy || !deletionPassword} onPress={deleteAccount}/>
        <Button title={copy.cancel} secondary disabled={busy} onPress={closeFlow}/>
      </>}
    </AccountModal>}
  </Screen>;
}

const accountStyles = themedStyles(colors => StyleSheet.create({
  summary: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 18, backgroundColor: colors.forest },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: colors.lime },
  initials: { fontSize: 18, fontWeight: "700", color: colors.onLime },
  name: { fontSize: 19, fontWeight: "700", color: colors.onStrong },
  role: { fontSize: 13, fontWeight: "600", color: colors.lime },
  profileEmail: { fontSize: 13, color: colors.onForest },
  section: { gap: 6 },
  sectionTitle: { fontSize: 13, fontWeight: "700", letterSpacing: .6, textTransform: "uppercase", color: colors.muted },
  sheetTitle: { fontSize: 20, fontWeight: "700", color: colors.text },
  group: { borderRadius: 16, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, paddingVertical: 8, paddingHorizontal: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowCopy: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 15, fontWeight: "600", color: colors.text },
  rowValue: { fontSize: 13, lineHeight: 18, color: colors.muted },
  trailing: { maxWidth: "38%", textAlign: "right", fontSize: 13, color: colors.muted },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  bullet: { flexDirection: "row", gap: 8 },
  bulletMark: { fontSize: 15, lineHeight: 18, color: colors.danger },
}));
