import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Alert, Linking, Pressable, StyleSheet, Switch, Text, View, type TextInput } from "react-native";
import type { Language, User } from "../../contracts/account";
import { request } from "./api";
import { registerPush, pushAvailable } from "./push";
import { messages, errorText } from "./i18n";
import { Field, Button, Icon, Notice, Card, Chip, Screen, useUI, themedStyles, type IconName } from "./ui";
import { usePrivacyPolicy } from "./PrivacyLinks";
import { NavigationSettings } from "./NavigationSettings";
import { AccountModal, ProfileScreen, type ProfileSection } from "./ProfileScreen";

type Input = ComponentRef<typeof TextInput>;
type Flow = ProfileSection | "password" | "delete" | null;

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
  const [themeError, setThemeError] = useState("");
  const passwordInputs = useRef<(Input | null)[]>([]);
  const policy = usePrivacyPolicy(user.language);
  const sq = user.language === "sq";
  const t = messages[user.language];
  const driver = user.role === "DRIVER";
  const copy = {
    details: sq ? "Të dhënat" : "Details", personal: sq ? "Të dhënat personale" : "Personal details", vehicle: sq ? "Automjeti" : "Vehicle",
    nameAndPhone: sq ? "Emri dhe telefoni" : "Name and phone", notSet: sq ? "Pa vendosur" : "Not set",
    preferences: sq ? "Preferencat" : "Preferences", appearance: sq ? "Pamja" : "Appearance",
    security: sq ? "Privatësia dhe siguria" : "Privacy and security", privacy: sq ? "Politika e privatësisë" : "Privacy policy",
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
    await perform(async () => {
      if (pushEnabled && !user.pushEnabled) await registerPush(token, true);
      const updated = await request<User>("/me/settings", token, "PATCH", { language, pushEnabled, version: user.version });
      onUpdate(updated);
      if (user.pushEnabled && !pushEnabled) await request("/me/devices", token, "DELETE");
    });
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
  const icons: Record<string, IconName> = { profile: "user", vehicle: "car", password: "lock", privacy: "doc", delete: "trash" };
  const tile = (icon: IconName, danger = false) => <View style={[layout.tile, danger && { backgroundColor: colors.dangerSurface }]}><Icon name={icon} size={18} color={danger ? colors.danger : colors.accentText}/></View>;
  const row = (key: string, label: string, value: string, onPress: () => void, first = false, danger = false) =>
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label} accessibilityState={{ disabled: busy }} disabled={busy} onPress={onPress}
      style={({ pressed }) => [layout.row, !first && layout.divider, pressed && { backgroundColor: colors.soft }]}>
      {tile(icons[key] ?? "chevronRight", danger)}
      <View style={layout.rowCopy}>
        <Text style={[layout.rowLabel, danger && { color: colors.danger }]}>{label}</Text>
        {value ? <Text style={layout.rowValue} numberOfLines={2}>{value}</Text> : null}
      </View>
      <Icon name="chevronRight" size={18} color={danger ? colors.danger : colors.muted}/>
    </Pressable>;
  const section = (title: string, children: ReactNode) => <View style={layout.section}>
    <Text accessibilityRole="header" style={layout.sectionTitle}>{title}</Text>
    <View style={layout.group}>{children}</View>
  </View>;
  return <Screen language={user.language} refresh={refresh}>
    <Text accessibilityRole="header" style={styles.title}>{t.overview}</Text>
    <View style={layout.summary}>
      <View accessible={false} style={layout.avatarRing}><View style={layout.avatar}><Text style={layout.initials}>{initials}</Text></View></View>
      <View style={layout.rowCopy}>
        <Text style={layout.name} numberOfLines={2}>{`${user.firstName ?? ""} ${user.lastName ?? ""}`.trim()}</Text>
        <Text style={layout.email} numberOfLines={1}>{user.email}</Text>
        {user.role && <View style={layout.role}><View style={layout.roleDot}/><Text style={layout.roleText}>{copy.roles[user.role]}</Text></View>}
      </View>
    </View>
    {section(copy.details, <>
      {row("profile", copy.personal, user.phone || copy.nameAndPhone, () => open("profile"), true)}
      {driver && row("vehicle", copy.vehicle, vehicle || copy.notSet, () => open("vehicle"))}
    </>)}
    {section(copy.preferences, <>
      <View style={layout.item}>
        <View style={layout.itemHead}>{tile("contrast")}<Text style={layout.rowLabel}>{copy.appearance}</Text></View>
        <View style={styles.wrap}>{(["light", "dark", "auto"] as const).map(option => <Chip key={option}
          title={option === "light" ? (sq ? "E çelët" : "Light") : option === "dark" ? (sq ? "E errët" : "Dark") : "Auto"}
          selected={preference === option} disabled={busy} onPress={() => void perform(() => setPreference(option), setThemeError)}/>)}</View>
        {preference === "auto" && <Text style={layout.rowValue}>{sq ? "Ndjek pamjen e pajisjes." : "Follows your device appearance."}</Text>}
        <Notice text={themeError ? errorText(new Error(themeError), user.language) : ""}/>
      </View>
      <View style={[layout.item, layout.divider]}>
        <View style={layout.itemHead}>{tile("globe")}<Text style={layout.rowLabel}>{t.language}</Text></View>
        <View style={styles.wrap}>{(["sq", "en"] as const).map(language => <Chip title={language === "sq" ? "Shqip" : "English"} selected={language === user.language} disabled={busy} key={language} onPress={() => void update(language, user.pushEnabled)}/>)}</View>
      </View>
      <View style={[layout.item, layout.divider]}>
        <View style={layout.switchRow}>
          {tile("bell")}
          <Text style={[layout.rowLabel, { flex: 1 }]}>{t.push}</Text>
          <Switch accessibilityLabel={t.push} value={pushAvailable && user.pushEnabled} disabled={busy || !pushAvailable} onValueChange={value => void update(user.language, value)} trackColor={{ true: colors.green, false: colors.track }} thumbColor="#ffffff"/>
        </View>
        <Text style={layout.rowValue}>{pushAvailable ? t.pushHint : sq ? "Njoftimet push nuk janë aktive në këtë version prove." : "Push notifications are not enabled in this preview build."}</Text>
      </View>
    </>)}
    <Notice text={error ? errorText(new Error(error), user.language) : ""}/>
    {error === "pushDenied" && <Button title={sq ? "Hap cilësimet e telefonit" : "Open phone settings"} secondary onPress={() => void Linking.openSettings().catch(() => setError("genericError"))}/>}
    <NavigationSettings language={user.language}/>
    {section(copy.security, <>
      {row("password", t.changePassword, "", () => open("password"), true)}
      {policy.url ? row("privacy", `${copy.privacy} ↗`, "", () => void policy.open()) : null}
      {driver && row("delete", copy.deleteAccount, "", () => open("delete"), false, true)}
    </>)}
    <Notice text={policy.error}/>
    <Button title={t.logout} secondary disabled={busy} onPress={() => void perform(onLogout)}/>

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
  summary: { flexDirection: "row", alignItems: "center", gap: 16, padding: 18, borderRadius: 26, backgroundColor: colors.surface,
    shadowColor: colors.shadow, shadowOpacity: .06, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  avatarRing: { width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: colors.lime, alignItems: "center", justifyContent: "center" },
  avatar: { width: 62, height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center", backgroundColor: colors.cockpit },
  initials: { fontSize: 22, fontWeight: "700", color: colors.lime, letterSpacing: .5 },
  name: { fontSize: 20, fontWeight: "700", letterSpacing: -.4, color: colors.text },
  email: { fontSize: 14, color: colors.muted },
  role: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, marginTop: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.soft },
  roleDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green },
  roleText: { fontSize: 12, fontWeight: "700", color: colors.accentText },
  section: { gap: 10, marginTop: 6 },
  sectionTitle: { fontSize: 17, fontWeight: "700", letterSpacing: -.2, color: colors.text },
  group: { borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 16, overflow: "hidden",
    shadowColor: colors.shadow, shadowOpacity: .05, shadowRadius: 16, shadowOffset: { width: 0, height: 5 }, elevation: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 62, paddingVertical: 12, marginHorizontal: -16, paddingHorizontal: 16 },
  tile: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.soft, alignItems: "center", justifyContent: "center" },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowCopy: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 16, fontWeight: "600", color: colors.text, flexShrink: 1 },
  rowValue: { fontSize: 13, lineHeight: 18, color: colors.muted },
  item: { paddingVertical: 14, gap: 10 },
  itemHead: { flexDirection: "row", alignItems: "center", gap: 14 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 44 },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  bullet: { flexDirection: "row", gap: 8 },
  bulletMark: { fontSize: 15, lineHeight: 18, color: colors.danger },
}));