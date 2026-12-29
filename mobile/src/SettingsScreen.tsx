import { useRef, useState } from "react";
import { Alert, Linking, View, Text, Switch } from "react-native";
import type { Language, User } from "../../contracts/account";
import { request } from "./api";
import { registerPush, pushAvailable } from "./push";
import { messages, errorText } from "./i18n";
import { Field, Button, Notice, Card, Chip, Screen, useUI } from "./ui";
import { PrivacyLinks } from "./PrivacyLinks";
import { NavigationSettings } from "./NavigationSettings";

export function SettingsScreen({ user, token, onUpdate, onLogout, onExpired, onDeleted, refresh, onBack, onOpenWorkspace }: { user: User; token: string; onUpdate: (value: User) => void; onLogout: () => Promise<void>; onExpired: () => Promise<void>; onDeleted: () => Promise<void>; refresh: () => Promise<void>; onBack: () => void; onOpenWorkspace?: () => void }) {
  const { colors, styles, preference, setPreference } = useUI();
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [currentPassword, setCurrentPassword] = useState(""), [newPassword, setNewPassword] = useState(""), [confirmation, setConfirmation] = useState("");
  const [deletionPassword, setDeletionPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deletionError, setDeletionError] = useState("");
  const [themeError, setThemeError] = useState("");
  const sq = user.language === "sq";
  const t = messages[user.language];
  async function perform(action: () => Promise<void>, reportError = setError) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); reportError("");
    try { await action(); } catch (failure) { reportError(failure instanceof Error ? failure.message : "genericError"); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function update(language: Language, pushEnabled: boolean) {
    await perform(async () => {
      if (pushEnabled && !user.pushEnabled) await registerPush(token, true);
      const updated = await request<User>("/me/settings", token, "PATCH", { language, pushEnabled, version: user.version });
      onUpdate(updated);
      if (!pushEnabled) await request("/me/devices", token, "DELETE");
    });
  }
  function confirmDeletion() {
    Alert.alert(
      sq ? "Të fshihet llogaria?" : "Delete your account?",
      sq ? "Fshirja është e pakthyeshme. Matjet dhe tarifat mbeten pa lidhje me profilin tënd." : "Deletion is permanent. Charging measurements and tariffs are kept without a link to your profile.",
      [
        { text: sq ? "Anulo" : "Cancel", style: "cancel" },
        { text: sq ? "Fshi llogarinë" : "Delete account", style: "destructive", onPress: () => void perform(async () => {
          await request("/auth/delete-account", token, "POST", { currentPassword: deletionPassword });
          setDeletionPassword("");
          await onDeleted();
          Alert.alert(sq ? "Llogaria u fshi" : "Account deleted");
        }, setDeletionError) },
      ],
    );
  }
  return <Screen language={user.language}>
    <Button title={user.language === "sq" ? "← Kthehu te llogaria" : "← Back to account"} secondary onPress={onBack}/>
    <Text accessibilityRole="header" style={styles.title}>{t.settings}</Text>
    <Card>
      <Text accessibilityRole="header" style={styles.label}>{sq ? "Pamja" : "Appearance"}</Text>
      <View style={styles.wrap}>{(["light", "dark", "auto"] as const).map(option => <Chip key={option}
        title={option === "light" ? (sq ? "E çelët" : "Light") : option === "dark" ? (sq ? "E errët" : "Dark") : "Auto"}
        selected={preference === option} disabled={busy} onPress={() => void perform(() => setPreference(option), setThemeError)}/>)}</View>
      {preference === "auto" && <Text style={styles.body}>{sq ? "Ndjek pamjen e pajisjes." : "Follows your device appearance."}</Text>}
      <Notice text={themeError ? errorText(new Error(themeError), user.language) : ""}/>
    </Card>
    <Card><Text style={styles.label}>{t.language}</Text><View style={styles.wrap}>{(["sq", "en"] as const).map(language => <Chip title={language === "sq" ? "Shqip" : "English"} selected={language === user.language} disabled={busy} key={language} onPress={() => void update(language, user.pushEnabled)}/>)}</View></Card>
    <Card><View style={styles.row}><Text style={[styles.label, { flex: 1 }]}>{t.push}</Text><Switch accessibilityLabel={t.push} value={pushAvailable && user.pushEnabled} disabled={busy || !pushAvailable} onValueChange={value => void update(user.language, value)} trackColor={{ true: colors.green }}/></View><Text style={styles.body}>{pushAvailable ? t.pushHint : user.language === "sq" ? "Njoftimet push nuk janë aktive në këtë version prove." : "Push notifications are not enabled in this preview build."}</Text></Card>
    <NavigationSettings language={user.language}/>
    {onOpenWorkspace && <Button title={sq ? "Hap panelin e plotë" : "Open full workspace"} secondary onPress={onOpenWorkspace}/>}
    <Notice text={error ? errorText(new Error(error), user.language) : ""}/>
    {error === "pushDenied" && <Button title={user.language === "sq" ? "Hap cilësimet e telefonit" : "Open phone settings"} secondary onPress={() => void Linking.openSettings().catch(() => setError("genericError"))}/>}
    <Card><Text style={[styles.label, { fontSize: 18 }]}>{t.changePassword}</Text>
      <Field label={t.currentPassword} value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry autoComplete="current-password" maxLength={128} editable={!busy}/>
      <Field label={t.newPassword} value={newPassword} onChangeText={setNewPassword} secureTextEntry autoComplete="new-password" maxLength={128} editable={!busy}/>
      <Field label={t.confirmPassword} value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" maxLength={128} editable={!busy}/>
      <Text style={styles.body}>{t.passwordHint}</Text>
      <Button title={busy ? t.working : t.changePassword} disabled={busy || !currentPassword || !newPassword || !confirmation} onPress={() => void perform(async () => {
        if (newPassword.length < 12) throw new Error("invalid_password");
        if (newPassword !== confirmation) throw new Error("passwordMismatch");
        await request("/auth/password", token, "POST", { currentPassword, newPassword });
        setCurrentPassword(""); setNewPassword(""); setConfirmation(""); await onExpired();
      })}/>
    </Card>
    <Button title={t.refresh} secondary disabled={busy} onPress={() => void perform(refresh)}/>
    <Card>
      <Text accessibilityRole="header" style={[styles.label, { fontSize: 18 }]}>{sq ? "Privatësia dhe llogaria" : "Privacy and account"}</Text>
      <PrivacyLinks language={user.language}/>
      {!deleting && <Button tone="danger" title={sq ? "Fshi llogarinë" : "Delete account"} disabled={busy} onPress={() => setDeleting(true)}/>}
      {deleting && <>
        <Text style={styles.body}>{sq ? "Shkruaj fjalëkalimin për të vazhduar me fshirjen e përhershme." : "Enter your password to continue with permanent deletion."}</Text>
        <Field label={t.currentPassword} value={deletionPassword} onChangeText={setDeletionPassword} secureTextEntry autoComplete="current-password" maxLength={128} editable={!busy}/>
        <Notice text={deletionError ? errorText(new Error(deletionError), user.language) : ""}/>
        <Button title={sq ? "Vazhdo me fshirjen" : "Continue to delete"} tone="danger" disabled={busy || !deletionPassword} onPress={confirmDeletion}/>
        <Button title={sq ? "Anulo" : "Cancel"} secondary disabled={busy} onPress={() => { setDeletionPassword(""); setDeletionError(""); setDeleting(false); }}/>
      </>}
    </Card>
    <Button title={t.logout} secondary disabled={busy} onPress={() => void perform(onLogout)}/>
  </Screen>;
}
